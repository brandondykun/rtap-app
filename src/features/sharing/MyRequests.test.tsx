import { fireEvent, screen, waitFor, within } from '@testing-library/react-native';

import { DEFAULT_ACCOUNT, useAccount, type AccountState } from '@/stores/account';
import { useInvitesStore } from '@/stores/invites';
import { useToast } from '@/stores/toast';
import { renderWithProviders } from '@/test-utils/render';

import * as api from './api';
import { MyRequests } from './MyRequests';

jest.mock('./api', () => {
  const actual = jest.requireActual('./api');
  return {
    ...actual,
    myInvites: jest.fn(),
    myRequests: jest.fn(),
    cancelRequest: jest.fn(),
  };
});
const mocked = api as jest.Mocked<typeof api>;

const USER = { id: 'u1', email: 'a@b.com', email_confirmed: true, public_id: 'VPR123', date_joined: '2026-11-19T00:00:00Z', subscription: null } as unknown as NonNullable<AccountState['user']>;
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

describe('MyRequests', () => {
  it('requests show Waiting for approval with Cancel, and Declined with Dismiss', async () => {
    server([], [WAITING, DECLINED]);
    await loaded();
    await renderWithProviders(<MyRequests />);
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
    await renderWithProviders(<MyRequests />);
    await fireEvent.press(screen.getByRole('button', { name: 'Cancel' }));
    await fireEvent.press(screen.getByRole('button', { name: 'Keep waiting' }));
    expect(screen.queryByRole('header', { name: 'Cancel request?' })).toBeNull();
    expect(mocked.cancelRequest).not.toHaveBeenCalled();
    expect(screen.getAllByTestId('request-card')).toHaveLength(1);
  });

  it('Dismiss on a declined request clears it without asking', async () => {
    server([], [DECLINED]);
    await loaded();
    await renderWithProviders(<MyRequests />);
    mocked.cancelRequest.mockResolvedValue(ok(undefined) as never);
    server([], []);
    await fireEvent.press(screen.getByRole('button', { name: 'Dismiss' }));
    expect(screen.queryByRole('header', { name: 'Cancel request?' })).toBeNull();
    await waitFor(() => expect(screen.queryByTestId('request-card')).toBeNull());
    expect(mocked.cancelRequest).toHaveBeenCalledWith('r2');
  });

  it('a waiting request goes once its mission is on this device (approved, arrived through sync), and the lists are fetched again', async () => {
    server([], [WAITING, DECLINED]);
    await loaded();
    await renderWithProviders(<MyRequests />);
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

  it('shows nothing with no requests', async () => {
    server([], []);
    await loaded();
    await renderWithProviders(<MyRequests />);
    expect(screen.queryByTestId('my-requests')).toBeNull();
  });
});
