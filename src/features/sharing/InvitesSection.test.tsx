import { fireEvent, screen, waitFor, within } from '@testing-library/react-native';

import { DEFAULT_ACCOUNT, useAccount, type AccountState } from '@/stores/account';
import { useInvitesStore } from '@/stores/invites';
import { useToast } from '@/stores/toast';
import { renderWithProviders } from '@/test-utils/render';

import * as api from './api';
import { InvitesSection } from './InvitesSection';

jest.mock('./api', () => {
  const actual = jest.requireActual('./api');
  return {
    ...actual,
    myInvites: jest.fn(),
    myRequests: jest.fn(),
    acceptInvite: jest.fn(),
    declineInvite: jest.fn(),
    cancelRequest: jest.fn(),
  };
});
const mocked = api as jest.Mocked<typeof api>;

const USER = { id: 'u1', email: 'a@b.com', email_confirmed: true, public_id: 'VPR123', date_joined: '2026-11-19T00:00:00Z', subscription: null } as unknown as NonNullable<AccountState['user']>;
const INVITE = {
  id: 'i1',
  mission: { id: 'm1', name: 'Op Northfield', member_count: 3 },
  invited_user: { public_id: 'VPR123', callsign: 'VIPER' },
  invited_by: { public_id: 'HAWK-2345', callsign: 'HAWK' },
  invited_by_callsign: 'HAWK',
  created_at: '2026-11-25T00:00:00Z',
} as unknown as api.ReceivedInvite;
const WAITING = { id: 'r1', mission_id: 'm2', mission_name: 'Op Cobra', member_count: 2, state: 'pending', created_at: 'x' } as api.JoinRequest;
const DECLINED = { id: 'r2', mission_id: 'm3', mission_name: 'Op Anvil', member_count: 5, state: 'declined', created_at: 'x' } as api.JoinRequest;

const ok = <T,>(value: T) => ({ ok: true as const, value });

function server(invites: api.ReceivedInvite[], requests: api.JoinRequest[]) {
  mocked.myInvites.mockResolvedValue(ok(invites) as never);
  mocked.myRequests.mockResolvedValue(ok(requests) as never);
}

beforeEach(() => {
  jest.clearAllMocks();
  useAccount.setState({ ...DEFAULT_ACCOUNT, user: USER });
  useInvitesStore.setState({ invites: [], requests: [] });
  useToast.setState({ toast: null });
});

async function loaded() {
  await useInvitesStore.getState().refresh();
}

describe('InvitesSection', () => {
  it('lists each invite with its mission, inviter callsign, member count and Accept / Decline', async () => {
    server([INVITE], []);
    await loaded();
    await renderWithProviders(<InvitesSection />);
    const card = screen.getByTestId('invite-card');
    expect(within(card).getByText('Op Northfield')).toBeTruthy();
    expect(within(card).getByText(/HAWK/)).toBeTruthy();
    expect(within(card).getByText(/3 members/)).toBeTruthy();
    expect(within(card).getByRole('button', { name: 'Accept' })).toBeTruthy();
    expect(within(card).getByRole('button', { name: 'Decline' })).toBeTruthy();
  });

  it("shows the inviter's rank and name after the callsign, and nothing extra when blank", async () => {
    server([{ ...INVITE, invited_by_rank: 'SGT', invited_by_first_name: 'John', invited_by_last_name: 'Smith' } as api.ReceivedInvite], []);
    await loaded();
    const view = await renderWithProviders(<InvitesSection />);
    expect(screen.getByText('Invited by HAWK · SGT John Smith · 3 members')).toBeTruthy();
    view.unmount();
    server([{ ...INVITE, invited_by_rank: '', invited_by_first_name: '', invited_by_last_name: '' } as api.ReceivedInvite], []);
    await loaded();
    await renderWithProviders(<InvitesSection />);
    expect(screen.getByText('Invited by HAWK · 3 members')).toBeTruthy();
  });

  it('requests show Waiting for approval with Cancel, and Declined with Dismiss', async () => {
    server([], [WAITING, DECLINED]);
    await loaded();
    await renderWithProviders(<InvitesSection />);
    const [waiting, declined] = screen.getAllByTestId('request-card');
    expect(within(waiting).getByText('Waiting for approval')).toBeTruthy();
    expect(within(waiting).getByRole('button', { name: 'Cancel' })).toBeTruthy();
    expect(within(declined).getByText('Declined')).toBeTruthy();
    expect(within(declined).getByRole('button', { name: 'Dismiss' })).toBeTruthy();

    mocked.cancelRequest.mockResolvedValue(ok(undefined) as never);
    server([], [DECLINED]);
    await fireEvent.press(within(waiting).getByRole('button', { name: 'Cancel' }));
    // It asks first.
    expect(screen.getByRole('header', { name: 'Cancel request?' })).toBeTruthy();
    expect(screen.getByText("You'll stop waiting to join Op Cobra. To ask again, scan its code.")).toBeTruthy();
    expect(mocked.cancelRequest).not.toHaveBeenCalled();
    await fireEvent.press(screen.getByRole('button', { name: 'Cancel request' }));
    await waitFor(() => expect(screen.getAllByTestId('request-card')).toHaveLength(1));
    expect(mocked.cancelRequest).toHaveBeenCalledWith('r1');
  });

  it('Keep waiting backs out of cancelling: nothing is sent and the request stays', async () => {
    server([], [WAITING]);
    await loaded();
    await renderWithProviders(<InvitesSection />);
    await fireEvent.press(screen.getByRole('button', { name: 'Cancel' }));
    await fireEvent.press(screen.getByRole('button', { name: 'Keep waiting' }));
    expect(screen.queryByRole('header', { name: 'Cancel request?' })).toBeNull();
    expect(mocked.cancelRequest).not.toHaveBeenCalled();
    expect(screen.getAllByTestId('request-card')).toHaveLength(1);
  });

  it('Dismiss on a declined request clears it without asking', async () => {
    server([], [DECLINED]);
    await loaded();
    await renderWithProviders(<InvitesSection />);
    mocked.cancelRequest.mockResolvedValue(ok(undefined) as never);
    server([], []);
    await fireEvent.press(screen.getByRole('button', { name: 'Dismiss' }));
    expect(screen.queryByRole('header', { name: 'Cancel request?' })).toBeNull();
    await waitFor(() => expect(screen.queryByTestId('request-card')).toBeNull());
    expect(mocked.cancelRequest).toHaveBeenCalledWith('r2');
  });

  it('a waiting request goes once its mission is on this phone (approved, arrived through sync), and the lists are fetched again', async () => {
    server([], [WAITING, DECLINED]);
    await loaded();
    await renderWithProviders(<InvitesSection />);
    expect(screen.getAllByTestId('request-card')).toHaveLength(2);
    mocked.myRequests.mockClear();
    server([], [DECLINED]);
    // Other missions, and a declined request's, change nothing.
    useInvitesStore.getState().settleJoined(new Set(['m9', 'm3']));
    expect(mocked.myRequests).not.toHaveBeenCalled();
    useInvitesStore.getState().settleJoined(new Set(['m9', 'm2']));
    await waitFor(() => expect(screen.getAllByTestId('request-card')).toHaveLength(1));
    expect(screen.queryByText('Op Cobra')).toBeNull();
    expect(mocked.myRequests).toHaveBeenCalledTimes(1);
  });

  it('accepting refetches the lists; the mission itself arrives through sync', async () => {
    server([INVITE], []);
    await loaded();
    await renderWithProviders(<InvitesSection />);
    mocked.acceptInvite.mockResolvedValue(ok({ mission_id: 'm1' }) as never);
    server([], []);
    await fireEvent.press(screen.getByRole('button', { name: 'Accept' }));
    await waitFor(() => expect(screen.queryByTestId('invite-card')).toBeNull());
    expect(mocked.acceptInvite).toHaveBeenCalledWith('i1');
    // It says where the mission will show, since it isn't there yet.
    expect(useToast.getState().toast).toMatchObject({ message: 'You joined Op Northfield. It shows on your Missions list once it syncs.', kind: 'info' });
  });

  it('declining sends the decline', async () => {
    server([INVITE], []);
    await loaded();
    await renderWithProviders(<InvitesSection />);
    mocked.declineInvite.mockResolvedValue(ok(undefined) as never);
    server([], []);
    await fireEvent.press(screen.getByRole('button', { name: 'Decline' }));
    await waitFor(() => expect(mocked.declineInvite).toHaveBeenCalledWith('i1'));
  });

  it('accepting without a subscription says what happened and what to do, and keeps the invite', async () => {
    server([INVITE], []);
    await loaded();
    await renderWithProviders(<InvitesSection />);
    mocked.acceptInvite.mockResolvedValue({ ok: false, error: { code: 'subscription_required', message: 'A subscription is needed to join shared missions.' } });
    await fireEvent.press(screen.getByRole('button', { name: 'Accept' }));
    await waitFor(() => expect(useToast.getState().toast).toMatchObject({
        message: "Sharing needs an active subscription, and this account doesn't have one. Your missions still work on this phone; once you've subscribed, tap Accept again.",
        kind: 'error',
      }),
    );
    expect(screen.getByTestId('invite-card')).toBeTruthy();
  });

  it('shows nothing when nothing waits', async () => {
    server([], []);
    await loaded();
    await renderWithProviders(<InvitesSection />);
    expect(screen.queryByTestId('invites-section')).toBeNull();
  });
});

describe('double taps', () => {
  it('a second tap while the first answer is out or the lists are refetching sends nothing more', async () => {
    server([INVITE], []);
    await loaded();
    await renderWithProviders(<InvitesSection />);
    let release: () => void = () => undefined;
    mocked.acceptInvite.mockResolvedValue(ok({ mission_id: 'm1' }) as never);
    // The refetch after the answer is held, so the card is still on screen while it runs.
    mocked.myInvites.mockImplementation(() => new Promise((r) => (release = () => r(ok([INVITE]) as never))));
    const accept = screen.getByRole('button', { name: 'Accept' });
    const decline = screen.getByRole('button', { name: 'Decline' });
    await fireEvent.press(accept);
    await fireEvent.press(accept);
    await waitFor(() => expect(mocked.myInvites).toHaveBeenCalled());
    await fireEvent.press(accept);
    await fireEvent.press(decline);
    expect(mocked.acceptInvite).toHaveBeenCalledTimes(1);
    expect(mocked.declineInvite).not.toHaveBeenCalled();
    release();
  });
});

describe('invites store', () => {
  it("an account switch while a fetch is out: the old account's answer is dropped and the new account gets its own fetch", async () => {
    const OTHER = { ...USER, id: 'u2' } as typeof USER;
    let answerA: (v: never) => void = () => undefined;
    mocked.myInvites.mockImplementationOnce(() => new Promise((r) => (answerA = r)));
    mocked.myRequests.mockResolvedValueOnce(ok([WAITING]) as never);
    const first = useInvitesStore.getState().refresh();
    useAccount.setState({ user: null });
    useAccount.setState({ user: OTHER });
    mocked.myInvites.mockResolvedValueOnce(ok([]) as never);
    mocked.myRequests.mockResolvedValueOnce(ok([]) as never);
    const second = useInvitesStore.getState().refresh();
    answerA(ok([INVITE]) as never);
    await Promise.all([first, second]);
    expect(mocked.myInvites).toHaveBeenCalledTimes(2);
    expect(useInvitesStore.getState()).toMatchObject({ invites: [], requests: [] });
  });

  it('signed out: nothing is fetched and nothing is kept', async () => {
    useAccount.setState({ ...DEFAULT_ACCOUNT, user: null });
    useInvitesStore.setState({ invites: [INVITE], requests: [WAITING] });
    await useInvitesStore.getState().refresh();
    expect(mocked.myInvites).not.toHaveBeenCalled();
    expect(mocked.myRequests).not.toHaveBeenCalled();
    expect(useInvitesStore.getState()).toMatchObject({ invites: [], requests: [] });
  });

  it('a failed fetch keeps what was shown', async () => {
    useInvitesStore.setState({ invites: [INVITE], requests: [] });
    mocked.myInvites.mockResolvedValue({ ok: false, error: { code: 'network', message: 'offline' } });
    mocked.myRequests.mockResolvedValue({ ok: false, error: { code: 'network', message: 'offline' } });
    await useInvitesStore.getState().refresh();
    expect(useInvitesStore.getState().invites).toEqual([INVITE]);
  });
});
