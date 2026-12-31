import { act, fireEvent, screen, waitFor, within } from '@testing-library/react-native';
import * as Location from 'expo-location';
import { create } from 'zustand';
import { AppState, Linking, Platform, type AppStateStatus } from 'react-native';

import { makeTestContext } from '@/lib/db/test-database';
import { DEFAULT_ACCOUNT, useAccount } from '@/stores/account';
import { useLocationSharing } from '@/stores/location-sharing';
import { DEFAULT_PHONE_ACCOUNTS, usePhoneAccounts } from '@/stores/phone-accounts';
import { useToast } from '@/stores/toast';
import type { components } from '@/lib/api/schema';
import { CommandContextProvider } from '@/lib/db/command-context-provider';
import { renderWithProviders } from '@/test-utils/render';
import { ThemeProvider } from '@/theme/ThemeProvider';

import * as refresh from '@/features/account/refresh-me';

import * as api from './api';
import { copyMadeHere } from './copy-mission';
import { TeamConfirmSheet, type TeamConfirmKind } from './TeamConfirmSheet';
import { TeamScreen } from './TeamScreen';
import { noteInvitesChanged } from './invites-changed';
import { useMissionIntent } from './mission-intent';
import { useSharingAnswers } from './sharing-answers';
import { syncLeaveCopy } from './sync-to-cloud';
import { BRAVO, M, ME, OWNER, serverMember, serverMission, setRun, sharedMission, signIn, user } from './team-fixtures';

const mockDims = { width: 390, height: 844, scale: 3, fontScale: 1 };
jest.mock('./sync-to-cloud', () => ({ ...jest.requireActual('./sync-to-cloud'), syncLeaveCopy: jest.fn(async () => true) }));
jest.mock('react-native/Libraries/Utilities/useWindowDimensions', () => ({ __esModule: true, default: () => mockDims }));
/** The confirm sheet Team opened (End sharing, Leave, Force remove): shown over it by TeamWithSheet until it goes. */
const useOpenSheet = create<{ params: Record<string, string> | null }>(() => ({ params: null }));
const CONFIRM_ROUTE = '/team/confirm/[missionId]';
const mockRouter = {
  push: jest.fn((to: { pathname?: string; params?: Record<string, string> }) => {
    if (to?.pathname === CONFIRM_ROUTE) useOpenSheet.setState({ params: to.params ?? null });
  }),
  replace: jest.fn(),
  dismissTo: jest.fn(() => useOpenSheet.setState({ params: null })),
  back: jest.fn(() => useOpenSheet.setState({ params: null })),
  canGoBack: () => true,
};
/** Team, and over it the confirm sheet it opened, as the route would show it. */
function TeamWithSheet() {
  const p = useOpenSheet((st) => st.params);
  return (
    <>
      <TeamScreen missionId={M} />
      {p ? (
        <TeamConfirmSheet
          kind={p.kind as TeamConfirmKind}
          missionId={p.missionId}
          mission={p.name}
          member={p.member ? { publicId: p.member, name: p.who } : undefined}
        />
      ) : null}
    </>
  );
}
let mockFocused = true;
jest.mock('expo-router', () => ({ useRouter: () => mockRouter, useIsFocused: () => mockFocused }));
jest.mock('./open-scanner', () => ({ openScanner: jest.fn() }));
// Turning Your location off owes the server a DELETE: here it fails with a server error, so it stays owed.
jest.mock('@/lib/api/client', () => ({
  ...jest.requireActual('@/lib/api/client'),
  api: { ...jest.requireActual('@/lib/api/client').api, DELETE: jest.fn(async () => ({ error: {}, response: new Response(null, { status: 500 }) })) },
}));
jest.mock('./api', () => {
  const actual = jest.requireActual('./api');
  const ok = (value: unknown) => jest.fn(async () => ({ ok: true, value }));
  return {
    ...actual,
    resetJoinCode: ok('P3WD8HNA'),
    listJoinRequests: ok([]),
    listMissionInvites: ok([]),
    approveRequest: ok({}),
    declineRequest: ok(undefined),
    cancelInvite: ok(undefined),
    inviteUser: ok({}),
    removeMember: ok(undefined),
    leaveMission: ok(undefined),
    reachServer: ok(undefined),
    setMembersCanInvite: ok({ members_can_invite: true }),
    missionSharing: ok(mockSharing('not_started')),
    startMissionOnServer: ok(mockSharing('running')),
    addOpPassOnServer: ok(mockSharing('running')),
    endMissionOnServer: ok(mockSharing('ended')),
    stopLocationsOnServer: ok(mockSharing('running')),
  };
});

/** A mission's sharing state as the server sends it: 2 of Squad's 9 members. */
function mockSharing(state: 'not_started' | 'running' | 'ended' | 'idle' | 'lapsed') {
  return {
    state,
    running: state === 'running',
    started_at: state === 'not_started' ? null : '2026-11-30T10:00:00Z',
    ended_at: state === 'ended' ? '2026-11-30T12:00:00Z' : null,
    runs_until: state === 'running' ? '2026-12-01T10:00:00Z' : null,
    location_stopped_at: null,
    players: 2,
    seats: 9,
    op_pass_expires_at: null,
    op_pass_plan: null,
    op_pass_ends_sharing: false,
  };
}

/** Renders Team again (its providers too), as when its focus changes. */
async function rerenderTeam(view: Awaited<ReturnType<typeof renderWithProviders>>) {
  await view.rerender(
    <CommandContextProvider value={view.ctx}>
      <ThemeProvider theme="dark">
        <TeamWithSheet />
      </ThemeProvider>
    </CommandContextProvider>,
  );
}

/** A member's Leave: the red row at the bottom of their You card (K9-BRAVO's, in sharedMission('member')). */
async function openLeave() {
  await fireEvent.press(await screen.findByRole('button', { name: 'Leave mission' }));
}

async function openTeam(ctx: ReturnType<typeof makeTestContext>) {
  const view = await renderWithProviders(<TeamWithSheet />, ctx);
  await screen.findByTestId('team-mission-name');
  return view;
}

const REQUEST = { id: '0aaaaaaa-1111-4111-8111-111111111111', public_id: 'KNAL-2345', callsign: 'K9-ALPHA', first_name: '', last_name: '', rank: '', created_at: '2026-11-24T00:00:00Z' };
const INVITE = {
  id: '0bbbbbbb-1111-4111-8111-111111111111',
  mission: { id: M, name: 'Op Northfield', member_count: 2 },
  invited_user: { public_id: 'HAWK-2345', preferred_callsign: 'HAWK' },
  invited_by: { public_id: OWNER, preferred_callsign: 'RAVEN' },
  invited_by_callsign: 'RAVEN',
  created_at: '2026-11-24T00:00:00Z',
};

beforeEach(() => {
  jest.clearAllMocks();
  useOpenSheet.setState({ params: null });
  Object.assign(mockDims, { width: 390, height: 844 });
  mockFocused = true;
  useAccount.setState(DEFAULT_ACCOUNT);
  usePhoneAccounts.setState(DEFAULT_PHONE_ACCOUNTS);
  useToast.setState({ toast: null });
  jest.mocked(api.listJoinRequests).mockResolvedValue({ ok: true, value: [REQUEST] });
  jest.mocked(api.listMissionInvites).mockResolvedValue({ ok: true, value: [INVITE] });
});

describe('TeamScreen', () => {
  it("is a page like Account: Close, TEAM and the code button pinned; the mission's name and the rest scroll under them", async () => {
    await openTeam(await sharedMission('member'));

    const top = within(screen.getByTestId('team-top'));
    expect(top.getByRole('header', { name: 'TEAM' })).toBeTruthy();
    expect(top.queryByText('RTAP')).toBeNull();
    await fireEvent.press(top.getByRole('button', { name: 'Show mission code' }));
    expect(mockRouter.push).toHaveBeenCalledWith({ pathname: '/team/code/[missionId]', params: { missionId: M } });
    // A modal: closed with ✕.
    expect(top.queryByRole('button', { name: 'Back' })).toBeNull();
    await fireEvent.press(top.getByRole('button', { name: 'Close' }));
    expect(mockRouter.back).toHaveBeenCalledTimes(1);
    const scroll = screen.getByTestId('team-scroll');
    expect(within(scroll).getByTestId('team-mission-name')).toHaveTextContent('Op Northfield');
    expect(screen.getByTestId('auth-contours')).toBeTruthy();
    expect(screen.getByTestId('team-top-divider').props.className).toContain('bg-transparent');
    await fireEvent.scroll(scroll, { nativeEvent: { contentOffset: { x: 0, y: 40 }, contentSize: { width: 390, height: 2000 }, layoutMeasurement: { width: 390, height: 600 } } });
    expect(screen.getByTestId('team-top-divider').props.className).toContain('bg-border-subtle');
  });

  it('top to bottom: sharing, requests, you, Mission settings, then Teammates (+ Invite, pending invites, teammates)', async () => {
    await openTeam(await sharedMission('owner'));
    await screen.findByTestId('team-invites');
    const order = ['Start sharing', 'Approve K9-ALPHA', 'Edit your callsign, rank and role in this mission', 'Members can add people', 'Invite someone', 'Cancel invite to HAWK', 'More for K9-BRAVO'];
    const all = screen.getAllByLabelText(new RegExp(`^(${order.join('|')})$`)).map((n) => n.props.accessibilityLabel);
    expect(all).toEqual(order);
  });

  it.each([
    ['portrait', { width: 390, height: 844 }],
    ['landscape', { width: 844, height: 390 }],
  ] as const)('%s on Android, a modal too: Close, not Back', async (_name, dims) => {
    Object.assign(mockDims, dims);
    const platform = jest.replaceProperty(Platform, 'OS', 'android');
    await openTeam(await sharedMission('member'));
    const top = within(screen.getByTestId('team-top'));
    expect(top.queryByRole('button', { name: 'Back' })).toBeNull();
    await fireEvent.press(top.getByRole('button', { name: 'Close' }));
    expect(mockRouter.back).toHaveBeenCalledTimes(1);
    platform.restore();
  });

  it('landscape: the same single scrolling column under the pinned bar (Close, TEAM, code)', async () => {
    Object.assign(mockDims, { width: 844, height: 390 });
    await openTeam(await sharedMission('owner'));

    const top = within(screen.getByTestId('team-top'));
    expect(top.getByRole('button', { name: 'Close' })).toBeTruthy();
    expect(top.getByRole('header', { name: 'TEAM' })).toBeTruthy();
    expect(top.getByRole('button', { name: 'Show mission code' })).toBeTruthy();
    expect(screen.queryByTestId('team-side-scroll')).toBeNull();
    const column = within(screen.getByTestId('team-scroll'));
    expect(column.getByTestId('team-mission-name')).toBeTruthy();
    expect(await column.findByTestId('team-requests')).toBeTruthy();
    expect(column.getByTestId('team-you')).toBeTruthy();
    expect(column.getByTestId('team-members')).toBeTruthy();
  });

  it('back on top from the scanner: asks for the invites at once, saying so while it does, and shows the new one', async () => {
    jest.mocked(api.listMissionInvites).mockResolvedValue({ ok: true, value: [] });
    const view = await openTeam(await sharedMission('owner'));
    await waitFor(() => expect(api.listMissionInvites).toHaveBeenCalledTimes(1));
    expect(screen.queryByTestId('team-invites-updating')).toBeNull();

    mockFocused = false;
    await rerenderTeam(view);
    noteInvitesChanged(M);
    let answer: (v: Awaited<ReturnType<typeof api.listMissionInvites>>) => void = () => {};
    jest.mocked(api.listMissionInvites).mockImplementationOnce(() => new Promise((r) => (answer = r)));
    mockFocused = true;
    await rerenderTeam(view);

    expect(await screen.findByText('Updating pending invites…')).toBeTruthy();
    expect(api.listMissionInvites).toHaveBeenCalledTimes(2);
    await act(async () => answer({ ok: true, value: [INVITE] }));
    expect(await screen.findByLabelText('Cancel invite to HAWK')).toBeTruthy();
    expect(screen.queryByTestId('team-invites-updating')).toBeNull();
  });

  it('back on top without an invite sent (Invite by ID or the scanner closed): asks nothing and shows no updating', async () => {
    const view = await openTeam(await sharedMission('owner'));
    await waitFor(() => expect(api.listMissionInvites).toHaveBeenCalledTimes(1));
    mockFocused = false;
    await rerenderTeam(view);
    mockFocused = true;
    await rerenderTeam(view);
    await act(async () => {});
    expect(api.listMissionInvites).toHaveBeenCalledTimes(1);
    expect(screen.queryByTestId('team-invites-updating')).toBeNull();
  });

  it('opening asks once: no second fetch as the role loads', async () => {
    await openTeam(await sharedMission('owner'));
    await waitFor(() => expect(api.listMissionInvites).toHaveBeenCalledTimes(1));
    await act(async () => {});
    expect(api.listMissionInvites).toHaveBeenCalledTimes(1);
    expect(screen.queryByTestId('team-invites-updating')).toBeNull();
  });

  it('shows its own toasts while on top (an invite sent from the scanner)', async () => {
    await openTeam(await sharedMission('owner'));
    await act(async () => useToast.getState().show('Invite sent to HAWK.', 'info'));
    expect(await screen.findByText('Invite sent to HAWK.')).toBeTruthy();
  });

  it('pulls to refresh requests and invites on Android', async () => {
    const platform = jest.replaceProperty(Platform, 'OS', 'android');
    try {
      await openTeam(await sharedMission('owner'));
      await waitFor(() => expect(api.listJoinRequests).toHaveBeenCalledTimes(1));

      await act(async () => screen.getByTestId('team-scroll').props.refreshControl.props.onRefresh());
      await waitFor(() => expect(api.listJoinRequests).toHaveBeenCalledTimes(2));
      expect(api.listMissionInvites).toHaveBeenCalledTimes(2);
    } finally {
      platform.restore();
    }
  });

  it('has no pull to refresh on iOS, where it stops the card taking taps (the timed refresh covers it)', async () => {
    const platform = jest.replaceProperty(Platform, 'OS', 'ios');
    try {
      await openTeam(await sharedMission('owner'));
      await waitFor(() => expect(api.listJoinRequests).toHaveBeenCalledTimes(1));
      expect(screen.getByTestId('team-scroll').props.refreshControl).toBeUndefined();
    } finally {
      platform.restore();
    }
  });

  it('owner sees the code with Reset, the switch, requests, members with Remove / Force remove, invites and Invite', async () => {
    await openTeam(await sharedMission('owner'));

    expect(await screen.findByLabelText('Members can add people')).toBeTruthy();
    expect(screen.getByText('Invite people and approve requests to join.')).toBeTruthy();
    await fireEvent.press(screen.getByLabelText('Show mission code'));
    expect(mockRouter.push).toHaveBeenCalledWith({ pathname: '/team/code/[missionId]', params: { missionId: M } });

    const requests = within(await screen.findByTestId('team-requests'));
    // The heading's count is the same amber circle as on Manage team, read with it.
    expect(requests.getByText('Requests')).toBeTruthy();
    expect(requests.getByTestId('team-requests-count')).toHaveTextContent('1');
    expect(requests.getByLabelText('Requests, 1 request waiting')).toBeTruthy();
    expect(requests.queryByText('Requests · 1')).toBeNull();
    expect(requests.getByText('K9-ALPHA')).toBeTruthy();
    expect(requests.getByLabelText('Approve K9-ALPHA')).toBeTruthy();
    expect(requests.getByLabelText('Decline K9-ALPHA')).toBeTruthy();

    // Teammates: everyone but you (you're in the You card), counted.
    const members = within(screen.getByTestId('team-members'));
    expect(members.getByText('Teammates · 1')).toBeTruthy();
    expect(members.queryByText('RAVEN')).toBeNull();
    expect(members.queryByText('YOU')).toBeNull();
    expect(members.getByText('K9-BRAVO')).toBeTruthy();
    expect(within(screen.getByTestId('team-you')).getByText('RAVEN')).toBeTruthy();
    await fireEvent.press(members.getByLabelText('More for K9-BRAVO'));
    expect(screen.getByLabelText('Remove K9-BRAVO')).toBeTruthy();
    expect(screen.getByLabelText('Force remove K9-BRAVO')).toBeTruthy();

    // Pending invites: muted rows at the top of Teammates.
    const invites = within(members.getByTestId('team-invites'));
    expect(invites.getByText('Pending invites · 1')).toBeTruthy();
    expect(invites.getByText('HAWK')).toBeTruthy();
    expect(invites.getByLabelText('Cancel invite to HAWK')).toBeTruthy();

    expect(members.getByRole('button', { name: 'Invite someone' })).toBeTruthy();
    expect(api.listJoinRequests).toHaveBeenCalledWith(M);
    expect(api.listMissionInvites).toHaveBeenCalledWith(M);
  });

  it('hides approver controls when switch is off', async () => {
    await openTeam(await sharedMission('member', 0));

    // Under the status line: whose it is.
    expect(await screen.findByTestId('team-hosted-by')).toHaveTextContent('Hosted by RAVEN');
    expect(screen.getByLabelText('Show mission code')).toBeTruthy();
    expect(within(screen.getByTestId('team-members')).getByText('RAVEN')).toBeTruthy();
    expect(within(screen.getByTestId('team-members')).getByText('OWNER')).toBeTruthy();
    expect(screen.getByLabelText('Show mission code')).toBeTruthy();
    expect(screen.queryByLabelText('Reset code')).toBeNull();
    expect(screen.queryByLabelText('Members can add people')).toBeNull();
    expect(screen.queryByTestId('team-requests')).toBeNull();
    expect(screen.queryByTestId('team-invites')).toBeNull();
    expect(screen.queryByRole('button', { name: 'Invite someone' })).toBeNull();
    // No ⋯ on anyone's row for a member.
    expect(screen.queryByLabelText('More for RAVEN')).toBeNull();
    expect(api.listJoinRequests).not.toHaveBeenCalled();
    expect(api.listMissionInvites).not.toHaveBeenCalled();
  });

  it('member with the switch on sees requests and Invite, but not Reset, the switch or Remove', async () => {
    await openTeam(await sharedMission('member', 1));

    expect(await screen.findByTestId('team-requests')).toBeTruthy();
    expect(screen.getByLabelText('Approve K9-ALPHA')).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Invite someone' })).toBeTruthy();
    expect(await screen.findByLabelText('Cancel invite to HAWK')).toBeTruthy();
    expect(screen.queryByLabelText('Members can add people')).toBeNull();
    expect(screen.queryByTestId('team-settings')).toBeNull();
    expect(screen.queryByLabelText('Reset code')).toBeNull();
    expect(screen.queryByLabelText('More for RAVEN')).toBeNull();
  });

  it('the switch going off while open hides the approver controls', async () => {
    const ctx = await sharedMission('member', 1);
    await openTeam(ctx);
    expect(await screen.findByTestId('team-requests')).toBeTruthy();

    await act(async () => serverMission(ctx.db, 0, OWNER));
    await waitFor(() => expect(screen.queryByTestId('team-requests')).toBeNull());
    expect(screen.queryByRole('button', { name: 'Invite someone' })).toBeNull();
  });

  it('Force remove asks first, with the exact copy, then removes with force', async () => {
    await openTeam(await sharedMission('owner'));
    await fireEvent.press(await screen.findByLabelText('More for K9-BRAVO'));
    await fireEvent.press(screen.getByLabelText('Force remove K9-BRAVO'));

    expect(mockRouter.push).toHaveBeenCalledWith({ pathname: CONFIRM_ROUTE, params: { missionId: M, kind: 'force_remove', name: 'Op Northfield', member: BRAVO, who: 'K9-BRAVO' } });
    expect(await screen.findByText('Force remove?')).toBeTruthy();
    expect(screen.getByText('K9-BRAVO leaves Op Northfield at once.')).toBeTruthy();
    expect(screen.getByText('Op Northfield is deleted from their device, with no copy kept.')).toBeTruthy();
    expect(screen.getByText("This can't be undone.")).toBeTruthy();
    expect(api.removeMember).not.toHaveBeenCalled();
    await fireEvent.press(screen.getByLabelText('Force remove'));
    await waitFor(() => expect(api.removeMember).toHaveBeenCalledWith(M, BRAVO, true));
    await waitFor(() => expect(screen.queryByText('Force remove?')).toBeNull());
  });

  it('Force remove of someone already gone closes the confirm and says so in a toast', async () => {
    jest.mocked(api.removeMember).mockResolvedValueOnce({ ok: false, error: { code: 'not_found', message: 'Not found.' } });
    await openTeam(await sharedMission('owner'));
    await fireEvent.press(await screen.findByLabelText('More for K9-BRAVO'));
    await fireEvent.press(screen.getByLabelText('Force remove K9-BRAVO'));
    await fireEvent.press(screen.getByLabelText('Force remove'));
    await waitFor(() => expect(screen.queryByText('Force remove?')).toBeNull());
    expect(useToast.getState().toast).toMatchObject({ message: "They're no longer in this mission. There's nothing else to do." });
  });

  it('a member with no callsign is shown, and named in Force remove, by public ID', async () => {
    const ctx = await sharedMission('owner');
    await serverMember(ctx.db, OWNER, '', true, '2026-11-20T00:00:00Z');
    await serverMember(ctx.db, BRAVO, '', false, '2026-11-21T00:00:00Z');
    await openTeam(ctx);

    const members = within(await screen.findByTestId('team-members'));
    expect(await within(screen.getByTestId('team-you')).findByText(OWNER)).toBeTruthy();
    expect(members.getByText(BRAVO)).toBeTruthy();
    await fireEvent.press(members.getByLabelText(`More for ${BRAVO}`));
    await fireEvent.press(screen.getByLabelText(`Force remove ${BRAVO}`));
    expect(await screen.findByText(`${BRAVO} leaves Op Northfield at once.`)).toBeTruthy();
  });

  /** The token the last leave sent. */
  const sentToken = () => jest.mocked(api.leaveMission).mock.calls.at(-1)![1];

  it('Leave (members only) asks first, with the exact copy and three choices; Keep a copy copies, leaves, and opens the copy', async () => {
    const ctx = await sharedMission('member');
    await openTeam(ctx);
    await openLeave();

    expect(await screen.findByText('Leave Op Northfield?')).toBeTruthy();
    expect(screen.getByText("You won't see your team's changes any more.")).toBeTruthy();
    expect(screen.getByText('Keep a copy to have it on this device, yours to change.')).toBeTruthy();
    expect(screen.getByLabelText('Leave without a copy')).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Cancel' })).toBeTruthy();
    expect(api.leaveMission).not.toHaveBeenCalled();
    await fireEvent.press(screen.getByLabelText('Keep a copy'));

    await waitFor(() => expect(api.leaveMission).toHaveBeenCalledWith(M, expect.any(String), true));
    const copy = await copyMadeHere(ctx.db, 'departure', M, sentToken());
    expect(copy).not.toBeNull();
    await waitFor(() => expect(mockRouter.push).toHaveBeenCalledWith({ pathname: '/missions/[missionId]', params: { missionId: copy } }));
    expect(mockRouter.dismissTo).toHaveBeenCalledWith('/');
    expect(mockRouter.dismissTo.mock.invocationCallOrder[0]).toBeLessThan(mockRouter.push.mock.invocationCallOrder.at(-1)!);
    expect(await ctx.db.getOptional('SELECT name FROM missions WHERE id = ?', [copy])).toEqual({ name: 'Op Northfield' });
    // Synced with a subscription, so it is on the account's other devices too.
    expect(syncLeaveCopy).toHaveBeenCalledWith(expect.anything(), copy);
  });

  it('Leave without a copy makes none, leaves, and goes to the Missions list', async () => {
    const ctx = await sharedMission('member');
    await openTeam(ctx);
    await openLeave();
    await fireEvent.press(screen.getByLabelText('Leave without a copy'));

    await waitFor(() => expect(mockRouter.dismissTo).toHaveBeenCalledWith('/'));
    expect(mockRouter.push).not.toHaveBeenCalledWith(expect.objectContaining({ pathname: '/missions/[missionId]' }));
    expect(api.leaveMission).toHaveBeenCalledWith(M, expect.any(String), false);
    expect(await ctx.db.getAll('SELECT id FROM missions WHERE created_by = ?', [BRAVO])).toEqual([]);
    expect(syncLeaveCopy).not.toHaveBeenCalled();
  });

  it('Leave offline says so and makes no copy', async () => {
    const ctx = await sharedMission('member');
    jest.mocked(api.reachServer).mockResolvedValueOnce({ ok: false, error: { code: 'offline', message: 'No connection. Try again.' } });
    await openTeam(ctx);
    await openLeave();
    await fireEvent.press(screen.getByLabelText('Keep a copy'));

    expect(await screen.findByText("Couldn't reach the server, so leaving Op Northfield was unsuccessful. Make sure you're online, then try again.")).toBeTruthy();
    expect(api.leaveMission).not.toHaveBeenCalled();
    expect(await ctx.db.getAll('SELECT id FROM missions WHERE created_by = ?', [BRAVO])).toEqual([]);
  });

  it('Leave refused after the copy keeps the copy and says what to do', async () => {
    const ctx = await sharedMission('member');
    jest.mocked(api.leaveMission).mockResolvedValueOnce({ ok: false, error: { code: 'owner_cannot_leave', message: "The owner can't leave; delete the mission instead." } });
    await openTeam(ctx);
    await openLeave();
    await fireEvent.press(screen.getByLabelText('Keep a copy'));

    expect(
      await screen.findByText(
        "Leaving Op Northfield didn't work, so you're still in the shared mission. Your copy is kept on this device. You own this mission, so you can't leave it. Delete it from your Missions list instead.",
      ),
    ).toBeTruthy();
    expect(mockRouter.dismissTo).not.toHaveBeenCalled();
    expect(await ctx.db.getOptional('SELECT 1 AS n FROM missions WHERE id = ?', [await copyMadeHere(ctx.db, 'departure', M, sentToken())])).toEqual({ n: 1 });
  });

  it("Leave answered not_found (no longer in it): the sheet closes, a toast says so, and Team goes to the Missions list", async () => {
    const ctx = await sharedMission('member');
    jest.mocked(api.leaveMission).mockResolvedValueOnce({ ok: false, error: { code: 'not_found', message: 'Not found.' } });
    await openTeam(ctx);
    await openLeave();
    await fireEvent.press(screen.getByLabelText('Keep a copy'));

    await waitFor(() => expect(mockRouter.dismissTo).toHaveBeenCalledWith('/'));
    expect(mockRouter.push).not.toHaveBeenCalledWith(expect.objectContaining({ pathname: '/missions/[missionId]' }));
    expect(useToast.getState().toast).toMatchObject({
      message:
        "You're no longer in Op Northfield, so there was nothing to leave: an earlier Leave may have gone through, or you left or were removed on another device. Your copy is kept on this device. Op Northfield is off your Missions list now; there's nothing else to do.",
    });
    expect(screen.queryByText('Leave Op Northfield?')).toBeNull();
    expect(api.leaveMission).toHaveBeenCalledTimes(1);
  });

  it('a Leave that throws says so, and Leave can be tapped again', async () => {
    const ctx = await sharedMission('member');
    const error = jest.spyOn(console, 'error').mockImplementation(() => {});
    jest.mocked(api.reachServer).mockRejectedValueOnce(new Error('boom'));
    await openTeam(ctx);
    await openLeave();
    await fireEvent.press(screen.getByLabelText('Keep a copy'));

    expect(
      await screen.findByText("Something went wrong while leaving Op Northfield, so it may not have finished. If Op Northfield is still on your Missions list, tap Leave again."),
    ).toBeTruthy();
    await fireEvent.press(screen.getByLabelText('Keep a copy'));
    await waitFor(() => expect(api.leaveMission).toHaveBeenCalledTimes(1));
    expect(api.reachServer).toHaveBeenCalledTimes(2);
    error.mockRestore();
  });

  it('the owner has no Leave mission (they delete the mission from Missions)', async () => {
    await openTeam(await sharedMission('owner'));
    await screen.findByTestId('team-you');
    expect(screen.queryByLabelText('More for RAVEN')).toBeNull();
    expect(screen.queryByLabelText('Leave mission')).toBeNull();
  });

  it("a member leaves from the red row at the bottom of their You card, not a ⋯", async () => {
    await openTeam(await sharedMission('member'));
    const you = within(await screen.findByTestId('team-you'));
    expect(you.getByRole('button', { name: 'Leave mission' })).toBeTruthy();
    expect(screen.queryByLabelText('More for K9-BRAVO')).toBeNull();
  });

  describe('Mission rank and callsign', () => {
    const card = async (who: { mission_callsign?: string; mission_rank?: string; callsign_note?: string; mission_role?: string; mission_leader?: number }, shown = 'K9-BRAVO 2', rank = '') => {
      const ctx = await sharedMission('member');
      await serverMember(ctx.db, BRAVO, shown, false, '2026-11-21T00:00:00Z', { rank, ...who });
      await serverMember(ctx.db, OWNER, 'RAVEN', true, '2026-11-20T00:00:00Z', { mission_callsign: 'RAVEN', callsign_note: 'numbered' });
      useAccount.setState({ user: { ...useAccount.getState().user!, preferred_callsign: 'K9-BRAVO' } });
      await openTeam(ctx);
      return within(await screen.findByTestId('team-you'));
    };

    it('sits above the teammates, outside any menu, and Edit opens the sheet', async () => {
      const you = await card({}, 'K9-BRAVO', 'SGT');
      expect(you.getByText('You')).toBeTruthy();
      expect(you.getByTestId('team-you-callsign')).toHaveTextContent('K9-BRAVO');
      expect(you.getByTestId('team-you-detail')).toHaveTextContent('SGT · No role');
      expect(you.queryByTestId('team-you-note')).toBeNull();
      const order = screen.getAllByTestId(/^team-(you|members)$/).map((n) => n.props.testID);
      expect(order).toEqual(['team-you', 'team-members']);
      await fireEvent.press(you.getByRole('button', { name: 'Edit your callsign, rank and role in this mission' }));
      expect(mockRouter.push).toHaveBeenCalledWith({ pathname: '/team/identity/[missionId]', params: { missionId: M } });
    });

    it('with no rank or role: Add rank and role, which opens Edit', async () => {
      const you = await card({}, 'K9-BRAVO');
      await fireEvent.press(you.getByRole('button', { name: 'Add rank and role' }));
      expect(mockRouter.push).toHaveBeenCalledWith({ pathname: '/team/identity/[missionId]', params: { missionId: M } });
    });

    it.each([
      [{ mission_role: '110102' }, 'SGT', 'SGT · Medic'],
      [{ mission_role: '110102' }, '', 'Medic'],
      [{ mission_role: '110102', mission_leader: 1 }, 'SGT', 'SGT · Medic, leader'],
      [{ mission_leader: 1 }, 'SGT', 'SGT · Leader'],
    ])('second line: rank and role words (%j, rank %p)', async (who, rank, line) => {
      const you = await card(who, 'K9-BRAVO', rank);
      expect(you.getByTestId('team-you-detail')).toHaveTextContent(line);
    });

    it('leads with the role symbol your team sees', async () => {
      const you = await card({ mission_role: '110102', mission_leader: 1 }, 'K9-BRAVO');
      expect(you.getByTestId('role-symbol-box')).toBeTruthy();
    });

    it('numbered', async () => {
      const you = await card({ mission_callsign: 'K9-BRAVO 2', callsign_note: 'numbered' });
      expect(you.getByText("K9-BRAVO is already taken in this mission, so you're K9-BRAVO 2 here. Tap Edit to change it.")).toBeTruthy();
    });

    it('kept', async () => {
      const you = await card({ callsign_note: 'kept' });
      expect(you.getByText("K9-BRAVO is already taken in this mission, so you're still K9-BRAVO 2 here. Tap Edit to change it.")).toBeTruthy();
    });

    it('set for this mission: no note, just the rank', async () => {
      const you = await card({ mission_rank: 'CPT' }, 'K9-BRAVO', 'CPT');
      expect(you.getByTestId('team-you-detail')).toHaveTextContent('CPT · No role');
      expect(you.queryByTestId('team-you-note')).toBeNull();
    });

    it('the member rows carry no note', async () => {
      await card({ mission_callsign: 'K9-BRAVO 2', callsign_note: 'numbered' });
      expect(within(screen.getByTestId('team-members')).queryByTestId('person-note')).toBeNull();
    });
  });

  it("teammates lead with the role symbol they show as on the map; requests and invites with initials", async () => {
    const ctx = await sharedMission('owner');
    await serverMember(ctx.db, BRAVO, 'K9-BRAVO', false, '2026-11-21T00:00:00Z', { mission_role: '110102' });
    await openTeam(ctx);
    const members = within(await screen.findByTestId('team-members'));
    await members.findByTestId('team-invites');
    expect(members.getAllByTestId('role-symbol-box')).toHaveLength(1);
    expect(within(screen.getByTestId('team-requests')).queryByTestId('role-symbol-box')).toBeNull();
  });

  it('Remove asks first, saying they keep a copy, then removes without force', async () => {
    await openTeam(await sharedMission('owner'));
    await fireEvent.press(await screen.findByLabelText('More for K9-BRAVO'));
    await fireEvent.press(screen.getByLabelText('Remove K9-BRAVO'));
    expect(mockRouter.push).toHaveBeenCalledWith({ pathname: CONFIRM_ROUTE, params: { missionId: M, kind: 'remove', name: 'Op Northfield', member: BRAVO, who: 'K9-BRAVO' } });
    expect(await screen.findByText('Remove?')).toBeTruthy();
    expect(screen.getByText(/^K9-BRAVO leaves Op Northfield at once\.$/)).toBeTruthy();
    expect(screen.getByText(/^They keep a copy of Op Northfield on their device\.$/)).toBeTruthy();
    expect(api.removeMember).not.toHaveBeenCalled();
    await fireEvent.press(screen.getByRole('button', { name: 'Remove' }));
    await waitFor(() => expect(api.removeMember).toHaveBeenCalledWith(M, BRAVO, false));
  });

  it('a member row shows rank and name under the callsign; with none, no detail line', async () => {
    const ctx = await sharedMission('owner');
    await serverMember(ctx.db, BRAVO, 'K9-BRAVO', false, '2026-11-21T00:00:00Z', { rank: 'SGT', first_name: 'John', last_name: 'Smith' });
    await openTeam(ctx);
    const members = within(await screen.findByTestId('team-members'));
    expect(await members.findByText('SGT John Smith')).toBeTruthy();
    expect(members.getAllByTestId('person-detail')).toHaveLength(1);
  });

  it('a member with no callsign is labelled by public ID and shows their name', async () => {
    const ctx = await sharedMission('owner');
    await serverMember(ctx.db, BRAVO, '', false, '2026-11-21T00:00:00Z', { first_name: 'Jane' });
    await openTeam(ctx);
    const members = within(await screen.findByTestId('team-members'));
    expect(await members.findByText(BRAVO)).toBeTruthy();
    expect(members.getByText('Jane')).toBeTruthy();
  });

  it('a pending request shows rank and name', async () => {
    jest.mocked(api.listJoinRequests).mockResolvedValue({ ok: true, value: [{ ...REQUEST, rank: 'CPL', first_name: 'Jane', last_name: 'Doe' }] });
    await openTeam(await sharedMission('owner'));
    const requests = within(await screen.findByTestId('team-requests'));
    expect(await requests.findByText('CPL Jane Doe')).toBeTruthy();
  });

  it('a request from someone with no callsign names them by public ID in Approve and Decline', async () => {
    jest.mocked(api.listJoinRequests).mockResolvedValue({ ok: true, value: [{ ...REQUEST, callsign: '' }] });
    await openTeam(await sharedMission('owner'));
    expect(await screen.findByLabelText('Approve KNAL-2345')).toBeTruthy();
    expect(screen.getByLabelText('Decline KNAL-2345')).toBeTruthy();
  });

  it('Approve and Decline answer the request', async () => {
    await openTeam(await sharedMission('owner'));
    await fireEvent.press(await screen.findByLabelText('Approve K9-ALPHA'));
    await waitFor(() => expect(api.approveRequest).toHaveBeenCalledWith(M, REQUEST.id));
    await fireEvent.press(screen.getByLabelText('Decline K9-ALPHA'));
    await waitFor(() => expect(api.declineRequest).toHaveBeenCalledWith(M, REQUEST.id));
  });

  it('the owner turns the switch on', async () => {
    await openTeam(await sharedMission('owner'));
    await fireEvent(await screen.findByLabelText('Members can add people'), 'valueChange', true);
    await waitFor(() => expect(api.setMembersCanInvite).toHaveBeenCalledWith(M, true));
  });

  it('+ Invite opens the sheet with the two ways to invite', async () => {
    await openTeam(await sharedMission('owner'));
    await fireEvent.press(await screen.findByRole('button', { name: 'Invite someone' }));
    expect(mockRouter.push).toHaveBeenCalledWith({ pathname: '/team/invite-choice/[missionId]', params: { missionId: M } });
  });

  describe('no teammates yet', () => {
    /** The owner's mission with nobody else in it. */
    async function aloneMission() {
      const ctx = await sharedMission('owner');
      await ctx.db.execute('DELETE FROM ps_data__synced_mission_members WHERE id = ?', [`r-${BRAVO}`]);
      return ctx;
    }

    it('one row says so and opens the invite sheet, in place of + Invite', async () => {
      jest.mocked(api.listMissionInvites).mockResolvedValue({ ok: true, value: [] });
      await openTeam(await aloneMission());
      const row = await screen.findByTestId('team-empty');
      expect(within(screen.getByTestId('team-members')).getByText('Teammates · 0')).toBeTruthy();
      expect(within(row).getByText('No teammates yet')).toBeTruthy();
      expect(within(row).getByText('Invite people to join this mission.')).toBeTruthy();
      // The row is the only Invite: the small one in the header is hidden.
      await fireEvent.press(screen.getByRole('button', { name: 'Invite someone' }));
      expect(mockRouter.push).toHaveBeenCalledWith({ pathname: '/team/invite-choice/[missionId]', params: { missionId: M } });
    });

    it('with a pending invite: the invite and + Invite, never the empty row, not even while the invites load', async () => {
      let answer: (v: Awaited<ReturnType<typeof api.listMissionInvites>>) => void = () => {};
      jest.mocked(api.listMissionInvites).mockImplementationOnce(() => new Promise((r) => (answer = r)));
      await openTeam(await aloneMission());
      expect(await screen.findByTestId('team-members-loading')).toBeTruthy();
      expect(screen.queryByTestId('team-empty')).toBeNull();
      await act(async () => answer({ ok: true, value: [INVITE] }));
      expect(await screen.findByLabelText('Cancel invite to HAWK')).toBeTruthy();
      expect(screen.queryByTestId('team-members-loading')).toBeNull();
      expect(screen.queryByTestId('team-empty')).toBeNull();
      expect(screen.getByRole('button', { name: 'Invite someone' })).toBeTruthy();
    });

    it("invites that won't load: the row still shows, so there is a way to invite", async () => {
      jest.mocked(api.listMissionInvites).mockResolvedValue({ ok: false, error: { code: 'unknown', message: 'Something went wrong. Try again.' } });
      await openTeam(await aloneMission());
      expect(await screen.findByTestId('team-empty')).toBeTruthy();
      expect(screen.getByTestId('team-load-error')).toBeTruthy();
    });

    it('teammates in the mission: no empty row', async () => {
      await openTeam(await sharedMission('owner'));
      await screen.findByTestId('team-invites');
      expect(screen.queryByTestId('team-empty')).toBeNull();
    });
  });

  it("requests and invites that won't load say so, with Try again", async () => {
    jest.mocked(api.listJoinRequests).mockResolvedValueOnce({ ok: false, error: { code: 'unknown', message: 'Something went wrong. Try again.' } });
    await openTeam(await sharedMission('owner'));
    expect(
      await screen.findByText("Couldn't load join requests and invites. Something went wrong on the server. Wait a moment, then tap Try again."),
    ).toBeTruthy();
    // In the problems slot, before You.
    const order = screen.getAllByTestId(/^team-(load-error|you)$/).map((n) => n.props.testID);
    expect(order).toEqual(['team-load-error', 'team-you']);
    await fireEvent.press(screen.getByRole('button', { name: 'Try again' }));
    await waitFor(() => expect(screen.queryByText(/Couldn't load/)).toBeNull());
  });

  it('refreshes requests and invites when the inbox stamp moves while open', async () => {
    const ctx = await sharedMission('owner');
    await openTeam(ctx);
    await waitFor(() => expect(api.listJoinRequests).toHaveBeenCalledTimes(1));
    // Let the stamp's first read land, then move it as sync would.
    await act(async () => new Promise((resolve) => setTimeout(resolve, 50)));
    await act(async () => {
      await ctx.db.execute('INSERT INTO inbox (id, changed_at) VALUES (?, ?)', ['u-me', '2026-12-14T10:00:00Z']);
    });
    await waitFor(() => expect(api.listJoinRequests).toHaveBeenCalledTimes(2));
    expect(api.listMissionInvites).toHaveBeenCalledTimes(2);
  });

  it('a file that does not sync says why and how to fix it, instead of the controls', async () => {
    const ctx = makeTestContext({ synced: false });
    await ctx.db.execute('INSERT INTO missions (id, name, created_at, updated_at) VALUES (?, ?, 1, 1)', [M, 'Op Northfield']);
    await openTeam(ctx);

    expect(screen.getByText('This mission stays on this device. Sign in, then Start sharing to bring your team in.')).toBeTruthy();
    expect(screen.queryByTestId('team-qr')).toBeNull();
    expect(screen.queryByRole('button', { name: 'Invite someone' })).toBeNull();
  });

  it("another account's missions open while signed in and subscribed: says why it doesn't sync and what to do", async () => {
    const ctx = makeTestContext({ synced: false });
    await ctx.db.execute('INSERT INTO missions (id, name, created_at, updated_at) VALUES (?, ?, 1, 1)', [M, 'Op Northfield']);
    useAccount.setState({ user: user(ME) });
    usePhoneAccounts.setState({ accounts: [{ userId: 'u-other', publicId: OWNER, callsign: 'RAVEN', email: 'raven@test', file: 'raven.db' }], openUserId: 'u-other' });
    await openTeam(ctx);

    expect(
      screen.getByText("This mission is in another account's missions on this device, so it stays here. Sign in to that account to share it."),
    ).toBeTruthy();
  });

  it('a personal mission in a syncing file: only on this device, and its host can start it', async () => {
    const ctx = makeTestContext({ synced: true, allShared: false });
    await ctx.db.execute('INSERT INTO missions (id, name, created_at, updated_at) VALUES (?, ?, 1, 1)', [M, 'Op Northfield']);
    signIn(ME);
    await openTeam(ctx);

    expect(screen.getByText('Only on this device. Start sharing to bring your team in.')).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Start sharing' })).toBeTruthy();
    expect(screen.queryByTestId('team-qr')).toBeNull();
    // Nothing to ask the server about a mission it doesn't have.
    expect(api.missionSharing).not.toHaveBeenCalled();
  });

  it('a host with nothing to start it with: Start sharing opens the sheet saying a subscription or Op Pass is needed', async () => {
    const ctx = makeTestContext({ synced: true, allShared: false });
    await ctx.db.execute('INSERT INTO missions (id, name, created_at, updated_at) VALUES (?, ?, 1, 1)', [M, 'Op Northfield']);
    signIn(ME);
    useAccount.setState({ user: { ...user(ME), subscription: null, op_passes: [] } });
    await openTeam(ctx);

    expect(screen.queryByRole('button', { name: 'See plans' })).toBeNull();
    await fireEvent.press(screen.getByRole('button', { name: 'Start sharing' }));
    expect(mockRouter.push).toHaveBeenCalledWith({ pathname: '/team/plan-needed/[missionId]', params: { missionId: M, name: 'Op Northfield' } });
    expect(api.startMissionOnServer).not.toHaveBeenCalled();
  });

  it('a host with a subscription sees no See plans', async () => {
    const ctx = makeTestContext({ synced: true, allShared: false });
    await ctx.db.execute('INSERT INTO missions (id, name, created_at, updated_at) VALUES (?, ?, 1, 1)', [M, 'Op Northfield']);
    signIn(ME);
    await openTeam(ctx);

    expect(screen.getByRole('button', { name: 'Start sharing' })).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'See plans' })).toBeNull();
  });

  it('a shared mission whose team has not synced yet: its state from the server, and Start', async () => {
    const ctx = makeTestContext({ synced: true });
    await serverMission(ctx.db, 0, ME);
    signIn(ME);
    await openTeam(ctx);

    expect(await screen.findByText('Not shared yet. Start sharing to bring your team in.')).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Start sharing' })).toBeTruthy();
  });

  it('shows the note in a card with an icon', async () => {
    const ctx = makeTestContext();
    await ctx.db.execute('INSERT INTO missions (id, name, created_at, updated_at) VALUES (?, ?, 1, 1)', [M, 'Op Northfield']);
    await openTeam(ctx);

    const card = screen.getByTestId('team-note');
    expect(card.props.className).toContain('rounded-2xl');
    expect(within(card).getByTestId('team-note-icon')).toBeTruthy();
    expect(within(card).getByText(/stays on this device/)).toBeTruthy();
  });
});

describe('TeamScreen sharing', () => {
  it('the owner starts the mission: the server is asked, and it shows running with its players and seats', async () => {
    const ctx = await sharedMission('owner');
    await openTeam(ctx);
    fireEvent.press(await screen.findByRole('button', { name: 'Start sharing' }));

    expect(await screen.findByLabelText('Live · 2/9 members')).toBeTruthy();
    expect(api.startMissionOnServer).toHaveBeenCalledWith(M, null);
    expect(screen.getByRole('button', { name: 'End sharing' })).toBeTruthy();
  });

  it('opening a running mission never shows Start first: a spinner until its state is read, then End', async () => {
    jest.mocked(api.missionSharing).mockResolvedValue({ ok: true, value: mockSharing('running') });
    const ctx = await sharedMission('owner');
    await setRun(ctx.db, M, 'running');
    // Every render, from the first, is checked: Start must never appear.
    let sawStart = false;
    const view = await renderWithProviders(<TeamScreen missionId={M} />, ctx);
    const check = () => {
      if (screen.queryByRole('button', { name: 'Start sharing' })) sawStart = true;
    };
    check();
    await waitFor(() => {
      check();
      expect(screen.getByRole('button', { name: 'End sharing' })).toBeTruthy();
    });
    expect(sawStart).toBe(false);
    view.unmount();
    jest.mocked(api.missionSharing).mockResolvedValue({ ok: true, value: mockSharing('not_started') });
  });

  it('a running mission with seats left: its count in the line\'s own colour', async () => {
    jest.mocked(api.missionSharing).mockResolvedValueOnce({ ok: true, value: mockSharing('running') });
    const ctx = await sharedMission('owner');
    await setRun(ctx.db, M, 'running');
    await openTeam(ctx);

    expect(await screen.findByLabelText('Live · 2/9 members')).toBeTruthy();
    expect(within(screen.getByTestId('team-sharing-players')).getByText('2/9').props.className).not.toContain('text-danger');
  });

  it('every seat taken: the player count shows red, and is read out as full', async () => {
    // Asked when Team opens, and again when the synced state arrives.
    const full = { ok: true as const, value: { ...mockSharing('running'), seats: 2 } };
    jest.mocked(api.missionSharing).mockResolvedValueOnce(full).mockResolvedValueOnce(full);
    const ctx = await sharedMission('owner');
    await setRun(ctx.db, M, 'running');
    await openTeam(ctx);

    expect(await screen.findByLabelText('Live · 2/2 members, mission full')).toBeTruthy();
    expect(within(screen.getByTestId('team-sharing-players')).getByText('2/2').props.className).toContain('text-danger');
    expect(screen.getByLabelText('Live · 2/2 members, mission full')).toBeTruthy();
  });

  it('End asks first, then ends it; everything stays', async () => {
    jest.mocked(api.missionSharing).mockResolvedValueOnce({ ok: true, value: mockSharing('running') });
    const ctx = await sharedMission('owner');
    await setRun(ctx.db, M, 'running');
    await openTeam(ctx);
    fireEvent.press(await screen.findByRole('button', { name: 'End sharing' }));
    expect(await screen.findByText('End sharing?')).toBeTruthy();
    // Its End sharing has the dark disc behind the stop mark, as on Team.
    expect(within(screen.getByTestId('team-confirm')).getByTestId('sheet-choice-disc')).toBeTruthy();
    expect(screen.getByText('Live locations turn off for everyone.')).toBeTruthy();
    expect(api.endMissionOnServer).not.toHaveBeenCalled();

    // The sheet's own End button (the last one) confirms.
    const ends = screen.getAllByRole('button', { name: 'End sharing' });
    await fireEvent.press(ends[ends.length - 1]);

    expect(await screen.findByText('Sharing ended. Start sharing again to pick up where you left off.')).toBeTruthy();
    expect(api.endMissionOnServer).toHaveBeenCalledWith(M);
  });

  it('the status line: the run tag, OWNER and seats for the host; the tag, the count and whose it is for a member', async () => {
    jest.mocked(api.missionSharing).mockResolvedValue({ ok: true, value: mockSharing('running') });
    const host = await sharedMission('owner');
    await setRun(host.db, M, 'running');
    const view = await openTeam(host);
    const line = within(await screen.findByTestId('team-sharing-status'));
    expect(await line.findByText('Live')).toBeTruthy();
    // Centred in the row with OWNER and the count, not pinned to its top.
    expect(line.getByTestId('mission-card-run').props.className).not.toContain('self-start');
    expect(line.getByText('OWNER')).toBeTruthy();
    expect(screen.getByTestId('team-sharing-caption')).toHaveTextContent('Live · your team sees updates as they happen');
    expect(screen.queryByTestId('team-hosted-by')).toBeNull();
    view.unmount();
    const member = await sharedMission('member');
    await setRun(member.db, M, 'running');
    await openTeam(member);
    const theirs = within(await screen.findByTestId('team-sharing-status'));
    expect(await screen.findByLabelText('Live · 2 members')).toBeTruthy();
    expect(theirs.queryByText('OWNER')).toBeNull();
    expect(screen.getByTestId('team-hosted-by')).toHaveTextContent('Hosted by RAVEN');
    // Members have no End, so no caption.
    expect(screen.queryByTestId('team-sharing-caption')).toBeNull();
    jest.mocked(api.missionSharing).mockResolvedValue({ ok: true, value: mockSharing('not_started') });
  });

  it.each([
    ['ended', 'ended', 'Ended', 'Sharing ended. Start sharing again to pick up where you left off.', 'By you · 1 min ago'],
    ['idle', 'stopped', 'Stopped', 'Stopped by itself after 24 hours unused. Start sharing again to pick up where you left off.', 'By itself · 1 min ago'],
  ] as const)('the host, %s: its tag, its line, Start, and when', async (state, run, tag, text, when) => {
    jest.mocked(api.missionSharing).mockResolvedValue({ ok: true, value: mockSharing(state) });
    const ctx = await sharedMission('owner');
    await setRun(ctx.db, M, run);
    await openTeam(ctx);
    expect(await screen.findByText(text)).toBeTruthy();
    expect(within(screen.getByTestId('team-sharing-status')).getByText(tag)).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Start sharing' })).toBeTruthy();
    expect(screen.getByTestId('team-sharing-when')).toHaveTextContent(when);
    jest.mocked(api.missionSharing).mockResolvedValue({ ok: true, value: mockSharing('not_started') });
  });

  it('ended from Team: once sync brings it, the caption says by you', async () => {
    jest.mocked(api.missionSharing).mockResolvedValueOnce({ ok: true, value: mockSharing('running') });
    const ctx = await sharedMission('owner');
    await setRun(ctx.db, M, 'running');
    await openTeam(ctx);
    fireEvent.press(await screen.findByRole('button', { name: 'End sharing' }));
    const ends = await screen.findAllByRole('button', { name: 'End sharing' });
    await fireEvent.press(ends[ends.length - 1]);
    await act(async () => setRun(ctx.db, M, 'ended'));
    expect(await screen.findByTestId('team-sharing-when')).toHaveTextContent(/^By you · /);
  });

  it("a host's stopped mission waits for the server's reason: no plain card that turns red a moment later", async () => {
    let answer: (v: Awaited<ReturnType<typeof api.missionSharing>>) => void = () => {};
    jest.mocked(api.missionSharing).mockImplementation(() => new Promise((r) => (answer = r)));
    const ctx = await sharedMission('owner');
    await setRun(ctx.db, M, 'stopped');
    await openTeam(ctx);
    expect(await screen.findByTestId('team-sharing-loading')).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Start sharing' })).toBeNull();
    expect(screen.queryByTestId('team-sharing-when')).toBeNull();
    await act(async () => answer({ ok: true, value: mockSharing('lapsed') }));
    expect(await screen.findByText(/^Stopped: your subscription or Op Pass has ended/)).toBeTruthy();
    jest.mocked(api.missionSharing).mockReset().mockResolvedValue({ ok: true, value: mockSharing('not_started') });
  });

  it("a host's stopped mission offline: the reason can't be asked, so the line that covers both, and Start", async () => {
    jest.mocked(api.missionSharing).mockResolvedValue({ ok: false, error: { code: 'offline', message: '' } });
    const ctx = await sharedMission('owner');
    await setRun(ctx.db, M, 'stopped');
    await openTeam(ctx);
    expect(await screen.findByText('Stopped by itself: unused for 24 hours, or your plan ran out. Start sharing again to pick up where you left off.')).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Start sharing' })).toBeTruthy();
    jest.mocked(api.missionSharing).mockResolvedValue({ ok: true, value: mockSharing('not_started') });
  });

  const LAPSED = 'Stopped: your subscription or Op Pass has ended. Get a subscription or an Op Pass in Plans, then start sharing again.';

  it("the host's plan ran out and nothing else covers it: the lapsed line in a red card, with See plans only", async () => {
    jest.mocked(api.missionSharing).mockResolvedValue({ ok: true, value: mockSharing('lapsed') });
    const ctx = await sharedMission('owner');
    useAccount.setState((st) => ({ user: st.user && { ...st.user, subscription: null, op_passes: [] } }));
    await setRun(ctx.db, M, 'stopped');
    await openTeam(ctx);
    expect(await screen.findByText(LAPSED)).toBeTruthy();
    expect(screen.getByRole('button', { name: 'See plans' })).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Start sharing' })).toBeNull();
    expect(screen.queryByTestId('team-sharing-when')).toBeNull();
    jest.mocked(api.missionSharing).mockResolvedValue({ ok: true, value: mockSharing('not_started') });
  });

  it('lapsed, but renewed (or with an Op Pass to use): Start sharing too, the same height as See plans', async () => {
    jest.mocked(api.missionSharing).mockResolvedValue({ ok: true, value: mockSharing('lapsed') });
    const ctx = await sharedMission('owner');
    await setRun(ctx.db, M, 'stopped');
    await openTeam(ctx);
    expect(await screen.findByText(LAPSED)).toBeTruthy();
    const start = screen.getByRole('button', { name: 'Start sharing' });
    expect(start.props.className).toContain('h-12');
    expect(screen.getByRole('button', { name: 'See plans' }).props.className).toContain('h-12');
    jest.mocked(api.missionSharing).mockResolvedValue({ ok: true, value: mockSharing('not_started') });
  });

  it('lapsed while this device still thinks a plan covers it: /me is asked again, so only See plans shows', async () => {
    jest.mocked(api.missionSharing).mockResolvedValue({ ok: true, value: mockSharing('lapsed') });
    const asked = jest.spyOn(refresh, 'refreshMe').mockImplementation(async () => {
      useAccount.setState((st) => ({ user: st.user && { ...st.user, subscription: null, op_passes: [] } }));
    });
    const ctx = await sharedMission('owner');
    await setRun(ctx.db, M, 'stopped');
    await openTeam(ctx);
    expect(await screen.findByText(LAPSED)).toBeTruthy();
    await waitFor(() => expect(screen.queryByRole('button', { name: 'Start sharing' })).toBeNull());
    expect(screen.getByRole('button', { name: 'See plans' })).toBeTruthy();
    expect(asked).toHaveBeenCalledTimes(1);
    asked.mockRestore();
    jest.mocked(api.missionSharing).mockResolvedValue({ ok: true, value: mockSharing('not_started') });
  });

  it('lapsed because its pass just ran out (after Team opened): the ended pass no longer counts, so only See plans shows', async () => {
    jest.mocked(api.missionSharing).mockResolvedValue({ ok: true, value: mockSharing('lapsed') });
    const pass = (expires: number) => ({
      id: 'p1', plan: 'platoon' as const, source: 'dev' as const, created_at: '2026-11-01T00:00:00Z', seats: 30, mission: M, expires_at: new Date(expires).toISOString(),
    });
    useAccount.setState((st) => ({ user: st.user && { ...st.user, subscription: null, op_passes: [pass(Date.now() + 3_600_000)] } }));
    const asked = jest.spyOn(refresh, 'refreshMe').mockImplementation(async () => {
      // The server ended it a moment ago: later than when Team opened, earlier than now.
      await new Promise((r) => setTimeout(r, 30));
      useAccount.setState((st) => ({ user: st.user && { ...st.user, op_passes: [pass(Date.now() - 1)] } }));
    });
    const ctx = await sharedMission('owner');
    useAccount.setState((st) => ({ user: st.user && { ...st.user, subscription: null, op_passes: [pass(Date.now() + 3_600_000)] } }));
    await setRun(ctx.db, M, 'stopped');
    await openTeam(ctx);
    expect(await screen.findByText(LAPSED)).toBeTruthy();
    await waitFor(() => expect(asked).toHaveBeenCalled());
    await waitFor(() => expect(screen.queryByRole('button', { name: 'Start sharing' })).toBeNull());
    expect(screen.getByRole('button', { name: 'See plans' })).toBeTruthy();
    asked.mockRestore();
    jest.mocked(api.missionSharing).mockResolvedValue({ ok: true, value: mockSharing('not_started') });
  });

  it("stopped on this device's clock a moment before the server agrees: Team asks again and shows the server's reason", async () => {
    jest.mocked(api.missionSharing).mockResolvedValueOnce({ ok: true, value: mockSharing('running') }).mockResolvedValue({ ok: true, value: mockSharing('lapsed') });
    useAccount.setState((st) => ({ user: st.user && { ...st.user, subscription: null, op_passes: [] } }));
    const ctx = await sharedMission('owner');
    useAccount.setState((st) => ({ user: st.user && { ...st.user, subscription: null, op_passes: [] } }));
    await setRun(ctx.db, M, 'stopped');
    await openTeam(ctx);
    expect(await screen.findByText(LAPSED, {}, { timeout: 5000 })).toBeTruthy();
    expect(jest.mocked(api.missionSharing).mock.calls.length).toBeGreaterThanOrEqual(2);
    jest.mocked(api.missionSharing).mockResolvedValue({ ok: true, value: mockSharing('not_started') });
  });

  it('asking again for the reason never swaps the card for a spinner', async () => {
    let answerAgain: (v: { ok: true; value: ReturnType<typeof mockSharing> }) => void = () => {};
    jest.mocked(api.missionSharing)
      .mockResolvedValueOnce({ ok: true, value: mockSharing('running') })
      .mockImplementationOnce(() => new Promise((r) => (answerAgain = r)))
      .mockResolvedValue({ ok: true, value: mockSharing('lapsed') });
    useAccount.setState((st) => ({ user: st.user && { ...st.user, subscription: null, op_passes: [] } }));
    const ctx = await sharedMission('owner');
    useAccount.setState((st) => ({ user: st.user && { ...st.user, subscription: null, op_passes: [] } }));
    await setRun(ctx.db, M, 'stopped');
    await openTeam(ctx);
    // The second ask is out (the server said running at first): the card stays meanwhile.
    await waitFor(() => expect(jest.mocked(api.missionSharing).mock.calls.length).toBe(2), { timeout: 5000 });
    expect(screen.queryByTestId('team-sharing-loading')).toBeNull();
    await act(async () => answerAgain({ ok: true, value: mockSharing('lapsed') }));
    expect(await screen.findByText(LAPSED)).toBeTruthy();
    jest.mocked(api.missionSharing).mockResolvedValue({ ok: true, value: mockSharing('not_started') });
  });

  it('a refused Start says what happened and what to do next', async () => {
    jest.mocked(api.startMissionOnServer).mockResolvedValueOnce({
      ok: false,
      error: { code: 'other_mission_running', message: 'No.', data: { mission_id: 'x', name: 'Op Alpha' } },
    });
    const ctx = await sharedMission('owner');
    await openTeam(ctx);
    fireEvent.press(await screen.findByRole('button', { name: 'Start sharing' }));

    await waitFor(() =>
      expect(useToast.getState().toast?.message).toBe('"Op Alpha" is already being shared, and you can share one mission at a time. End sharing it, then tap Start sharing again.'),
    );
  });

  it('a member sees whether it runs (as synced, asking nothing while it is stopped), but has no Start or End', async () => {
    const ctx = await sharedMission('member');
    await setRun(ctx.db, M, 'ended');
    await openTeam(ctx);

    expect(await screen.findByText('Its host ended sharing. You can look but not change it until they start sharing again.')).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Start sharing' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'End sharing' })).toBeNull();
    expect(api.missionSharing).not.toHaveBeenCalled();
    // Its host starts it: the line follows as soon as sync brings it.
    await act(async () => setRun(ctx.db, M, 'running'));
    expect(await screen.findByLabelText('Live · 2 members')).toBeTruthy();
  });

  it('a member of a mission that stopped by itself is told, with no Start', async () => {
    const ctx = await sharedMission('member');
    await setRun(ctx.db, M, 'stopped');
    await openTeam(ctx);
    expect(await screen.findByText('Stopped by itself. You can look but not change it until its host starts sharing it again.')).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Start sharing' })).toBeNull();
  });

  it("an Op Pass whose end stops sharing: when, for the host and for members", async () => {
    const onPass = { ok: true as const, value: { ...mockSharing('running'), op_pass_plan: 'platoon' as const, op_pass_expires_at: new Date(2099, 11, 4, 14, 5).toISOString(), op_pass_ends_sharing: true } };
    jest.mocked(api.missionSharing).mockResolvedValue(onPass);
    const host = await sharedMission('owner');
    await setRun(host.db, M, 'running');
    const view = await openTeam(host);
    expect(await screen.findByText('Sharing stops 4 Dec 2099, 14:05, when your Platoon Op Pass ends.')).toBeTruthy();
    view.unmount();
    const member = await sharedMission('member');
    await setRun(member.db, M, 'running');
    await openTeam(member);
    expect(await screen.findByText('Sharing stops 4 Dec 2099, 14:05, when its Platoon Op Pass ends.')).toBeTruthy();
    jest.mocked(api.missionSharing).mockResolvedValue({ ok: true, value: mockSharing('not_started') });
  });

  it('an Op Pass the subscription takes over from: the host is told; members see nothing', async () => {
    const onPass = { ok: true as const, value: { ...mockSharing('running'), op_pass_plan: 'platoon' as const, op_pass_expires_at: new Date(2099, 11, 4, 14, 5).toISOString(), op_pass_ends_sharing: false } };
    jest.mocked(api.missionSharing).mockResolvedValue(onPass);
    const host = await sharedMission('owner');
    await setRun(host.db, M, 'running');
    await openTeam(host);
    expect(await screen.findByText('Platoon Op Pass until 4 Dec 2099, 14:05. Your subscription covers the mission after that.')).toBeTruthy();
    jest.mocked(api.missionSharing).mockResolvedValue({ ok: true, value: mockSharing('not_started') });
  });
});


describe('TeamScreen seats', () => {
  type OpPass = components['schemas']['OpPass'];
  const opPass = (id: string, plan: 'squad' | 'platoon', seats: number, over: Partial<OpPass> = {}): OpPass => ({
    id,
    plan,
    source: 'test_store',
    created_at: '2026-11-30T00:00:00Z',
    seats,
    mission: null,
    expires_at: null,
    ...over,
  });
  /** The owner on Squad monthly (9 seats), with these Op Passes. */
  const owns = (passes: OpPass[], squad = true) => {
    const me = user(OWNER);
    useAccount.setState({
      user: {
        ...me,
        subscription: squad ? { plan: 'squad', source: 'test_store', expires_at: '2099-01-01T00:00:00Z', seats: 9, period: 'monthly' } : null,
        op_passes: passes,
      },
    });
  };

  it('with a subscription and an Op Pass that both fit, Start opens Start with… to pick', async () => {
    const ctx = await sharedMission('owner');
    owns([opPass('pp', 'platoon', 30)]);
    await openTeam(ctx);
    await fireEvent.press(await screen.findByRole('button', { name: 'Start sharing' }));
    expect(api.startMissionOnServer).not.toHaveBeenCalled();
    expect(mockRouter.push).toHaveBeenCalledWith({ pathname: '/team/cover/[missionId]', params: { missionId: M, mode: 'start', players: '2', seats: '9' } });
  });

  it('with just one Op Pass and no subscription, Start still opens Start with…: a pass is only used on purpose', async () => {
    const ctx = await sharedMission('owner');
    owns([opPass('pp', 'platoon', 30)], false);
    await openTeam(ctx);
    await fireEvent.press(await screen.findByRole('button', { name: 'Start sharing' }));
    expect(api.startMissionOnServer).not.toHaveBeenCalled();
    expect(mockRouter.push).toHaveBeenCalledWith({ pathname: '/team/cover/[missionId]', params: { missionId: M, mode: 'start', players: '2', seats: '9' } });
  });

  it('a personal mission with only an Op Pass: the first Start opens Start with…, not a refused start', async () => {
    const ctx = makeTestContext({ synced: true, allShared: false });
    await ctx.db.execute('INSERT INTO missions (id, name, created_at, updated_at) VALUES (?, ?, 1, 1)', [M, 'Op Northfield']);
    signIn(ME);
    useAccount.setState({ user: { ...user(ME), subscription: null, op_passes: [opPass('sp', 'squad', 9)] } });
    await openTeam(ctx);
    await fireEvent.press(screen.getByRole('button', { name: 'Start sharing' }));
    expect(api.startMissionOnServer).not.toHaveBeenCalled();
    expect(mockRouter.push).toHaveBeenCalledWith({ pathname: '/team/cover/[missionId]', params: { missionId: M, mode: 'start', players: '1', seats: '0' } });
  });

  it('back from Plans having bought to start sharing it: starts it', async () => {
    const ctx = await sharedMission('owner');
    owns([]);
    await openTeam(ctx);
    await screen.findByRole('button', { name: 'Start sharing' });
    await act(async () => useMissionIntent.getState().ask(M, 'start'));
    expect(await screen.findByLabelText('Live · 2/9 members')).toBeTruthy();
    expect(api.startMissionOnServer).toHaveBeenCalledWith(M, null);
    expect(useMissionIntent.getState().intent).toBeNull();
  });

  it('with only the subscription, Start starts', async () => {
    const ctx = await sharedMission('owner');
    owns([]);
    await openTeam(ctx);
    fireEvent.press(await screen.findByRole('button', { name: 'Start sharing' }));
    expect(await screen.findByLabelText('Live · 2/9 members')).toBeTruthy();
    expect(api.startMissionOnServer).toHaveBeenCalledWith(M, null);
  });

  it('full while running: how to make room, Use an Op Pass (when there is a bigger one) and See plans', async () => {
    const full = { ok: true as const, value: { ...mockSharing('running'), seats: 2 } };
    jest.mocked(api.missionSharing).mockResolvedValueOnce(full).mockResolvedValueOnce(full);
    const ctx = await sharedMission('owner');
    owns([opPass('pp', 'platoon', 30)]);
    await setRun(ctx.db, M, 'running');
    await openTeam(ctx);
    expect(await screen.findByText(/^No seats left\. Use one of your Op Passes/)).toBeTruthy();
    await fireEvent.press(screen.getByRole('button', { name: 'Use an Op Pass' }));
    expect(mockRouter.push).toHaveBeenCalledWith({ pathname: '/team/cover/[missionId]', params: { missionId: M, mode: 'add', players: '2', seats: '2' } });
    await fireEvent.press(screen.getByRole('button', { name: 'See plans' }));
    expect(mockRouter.push).toHaveBeenCalledWith('/plans');
  });

  it('full with no bigger pass: upgrade or buy one in Plans', async () => {
    const full = { ok: true as const, value: { ...mockSharing('running'), seats: 2 } };
    jest.mocked(api.missionSharing).mockResolvedValueOnce(full).mockResolvedValueOnce(full);
    const ctx = await sharedMission('owner');
    owns([]);
    await setRun(ctx.db, M, 'running');
    await openTeam(ctx);
    expect(await screen.findByText('No seats left. To add more members, upgrade your subscription or get a larger Op Pass in Plans.')).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Use an Op Pass' })).toBeNull();
    expect(screen.getByRole('button', { name: 'See plans' })).toBeTruthy();
  });

  it('stopped with more members than anything allows: how many to remove, See plans, and no Start', async () => {
    const ctx = await sharedMission('owner');
    owns([], false);
    // A spent Squad pass and a Squad pass not used: 9 seats at most, for 10 members.
    useAccount.setState((st) => ({ user: st.user && { ...st.user, op_passes: [opPass('s', 'squad', 9)] } }));
    for (let i = 0; i < 8; i++) await serverMember(ctx.db, `X${i}AA-2345`, `X${i}`, false, '2026-11-22T00:00:00Z');
    await setRun(ctx.db, M, 'stopped');
    await openTeam(ctx);
    expect(await screen.findByText(/^Too many members to share it: 10, and your plan allows 9\. Remove 1 member below/)).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Start sharing' })).toBeNull();
    expect(screen.getByRole('button', { name: 'See plans' })).toBeTruthy();
  });

  it("shows Start with…'s answer at once", async () => {
    const ctx = await sharedMission('owner');
    owns([opPass('pp', 'platoon', 30)]);
    await openTeam(ctx);
    await screen.findByRole('button', { name: 'Start sharing' });
    await act(async () => useSharingAnswers.getState().publish(M, { ...mockSharing('running'), seats: 30, op_pass_plan: 'platoon' }));
    expect(await screen.findByLabelText('Live · 2/30 members')).toBeTruthy();
  });
});

describe('TeamScreen: your location', () => {
  const getBackground = Location.getBackgroundPermissionsAsync as jest.Mock;
  const getForeground = Location.getForegroundPermissionsAsync as jest.Mock;
  const GRANTED = { status: 'granted', granted: true };
  const DENIED = { status: 'denied', granted: false };
  const BACKGROUND = 'Shared, also in the background';
  const MAP_OPEN = 'Shared while the map is open. Allow Always in Settings to share in the background.';
  const NO_LOCATION = 'Not shared. Allow location for RTAP in Settings to share it.';
  const allow = (permission: 'always' | 'whenInUse' | 'denied') => {
    getBackground.mockResolvedValue(permission === 'always' ? GRANTED : DENIED);
    getForeground.mockResolvedValue(permission === 'denied' ? DENIED : GRANTED);
  };
  /** A member (or the owner) of the shared mission, running, with live locations on for the account. */
  const asLive = async (me: 'owner' | 'member', run: 'running' | 'stopped' | 'ended' | 'not_started' = 'running') => {
    const ctx = await sharedMission(me);
    await setRun(ctx.db, M, run);
    useAccount.setState((st) => ({ user: st.user && { ...st.user, live_locations: true } }));
    return ctx;
  };
  const row = () => screen.findByTestId('team-your-location');

  beforeEach(() => {
    useLocationSharing.setState({ byMission: {}, legacyOffBefore: null, liveClearPending: [], askedForAlways: false });
    allow('whenInUse');
  });
  afterEach(() => {
    getBackground.mockReset().mockResolvedValue(DENIED);
    getForeground.mockReset().mockResolvedValue(DENIED);
    jest.restoreAllMocks();
  });

  it.each([
    ['always', BACKGROUND],
    ['whenInUse', MAP_OPEN],
  ] as const)('on, with %s: says how it is shared', async (permission, status) => {
    allow(permission);
    await openTeam(await asLive('member'));
    const card = within(await row());
    expect(card.getByText('Your location')).toBeTruthy();
    expect(await card.findByText(status)).toBeTruthy();
    expect(card.getByLabelText('Your location').props.value).toBe(true);
    expect(card.queryByRole('button', { name: 'Open Settings' }) === null).toBe(permission === 'always');
  });

  it('only While Using: Open Settings opens the app\'s Settings page', async () => {
    const open = jest.spyOn(Linking, 'openSettings').mockResolvedValue();
    await openTeam(await asLive('owner'));
    await fireEvent.press(await within(await row()).findByRole('button', { name: 'Open Settings' }));
    expect(open).toHaveBeenCalledTimes(1);
  });

  it('no location permission: not shared, allow location in Settings, and Open Settings', async () => {
    allow('denied');
    const open = jest.spyOn(Linking, 'openSettings').mockResolvedValue();
    await openTeam(await asLive('member'));
    const card = within(await row());
    expect(await card.findByText(NO_LOCATION)).toBeTruthy();
    expect(card.queryByText(MAP_OPEN)).toBeNull();
    await fireEvent.press(card.getByRole('button', { name: 'Open Settings' }));
    expect(open).toHaveBeenCalledTimes(1);
  });

  it.each(['stopped', 'ended', 'not_started'] as const)('a mission %s: the switch, but no status (nothing is shared while it isn\'t running)', async (run) => {
    allow('always');
    await openTeam(await asLive('member', run));
    const card = within(await row());
    await act(async () => {});
    expect(card.getByLabelText('Your location').props.value).toBe(true);
    for (const text of [BACKGROUND, MAP_OPEN, NO_LOCATION]) expect(card.queryByText(text)).toBeNull();
    expect(card.queryByRole('button', { name: 'Open Settings' })).toBeNull();
    // On, it waits for the mission: shared once it starts, or paused while it's ended or stopped.
    const waiting = { not_started: 'Turned on · shared once sharing starts', ended: 'Turned on · paused while sharing is ended', stopped: 'Turned on · paused while sharing is stopped' };
    expect(card.getByText(waiting[run])).toBeTruthy();
  });

  it('sits in the You card, under your callsign', async () => {
    await openTeam(await asLive('member'));
    expect(within(await screen.findByTestId('team-you')).getByTestId('team-your-location')).toBeTruthy();
  });

  it('shows no status until the permission is read: never a guess', async () => {
    let answer: (v: typeof GRANTED) => void = () => {};
    getBackground.mockImplementationOnce(() => new Promise((r) => (answer = r)));
    await openTeam(await asLive('member'));
    const card = within(await row());
    expect(card.queryByText(BACKGROUND)).toBeNull();
    expect(card.queryByText(MAP_OPEN)).toBeNull();
    expect(card.queryByText('Not shared')).toBeNull();
    await act(async () => answer(GRANTED));
    expect(await card.findByText(BACKGROUND)).toBeTruthy();
  });

  it('reads the permission again when the app comes back (Always allowed in Settings)', async () => {
    let appStateCb: ((s: AppStateStatus) => void) | null = null;
    jest.spyOn(AppState, 'addEventListener').mockImplementation((_t, cb) => {
      appStateCb = cb as (s: AppStateStatus) => void;
      return { remove: () => {} } as never;
    });
    await openTeam(await asLive('member'));
    const card = within(await row());
    expect(await card.findByText(MAP_OPEN)).toBeTruthy();
    allow('always');
    await act(async () => appStateCb?.('background'));
    await act(async () => appStateCb?.('active'));
    expect(await card.findByText(BACKGROUND)).toBeTruthy();
    expect(card.queryByRole('button', { name: 'Open Settings' })).toBeNull();
  });

  it('turned off: Not shared, and the server is told to clear it; on again, shared again', async () => {
    const ctx = await asLive('member');
    await openTeam(ctx);
    const card = within(await row());
    await fireEvent(card.getByLabelText('Your location'), 'valueChange', false);
    expect(await card.findByText('Not shared')).toBeTruthy();
    expect(card.queryByRole('button', { name: 'Open Settings' })).toBeNull();
    expect(useLocationSharing.getState().byMission[M]?.on).toBe(false);
    expect(useLocationSharing.getState().liveClearPending).toContain(M);

    await fireEvent(card.getByLabelText('Your location'), 'valueChange', true);
    expect(useLocationSharing.getState().byMission[M]?.on).toBe(true);
    // The clear is still owed (nothing is sent until it goes through): no status until then.
    await act(async () => {});
    expect(card.getByLabelText('Your location').props.value).toBe(true);
    expect(card.queryByText(MAP_OPEN)).toBeNull();
    expect(card.queryByText('Not shared')).toBeNull();
    await act(async () => useLocationSharing.getState().removeClearPending(M));
    expect(await card.findByText(MAP_OPEN)).toBeTruthy();
  });

  it('turning on acknowledges the owner stop already synced, so it stays on', async () => {
    const ctx = await asLive('member');
    const stop = '2026-12-01T10:00:00.000Z';
    await ctx.db.execute('UPDATE missions SET location_stopped_at = ? WHERE id = ?', [stop, M]);
    await openTeam(ctx);
    const card = within(await row());
    // Synced while the app was closed: the switch turned off when Team opened, with the notice.
    await waitFor(() => expect(card.getByLabelText('Your location').props.value).toBe(false));
    expect(useToast.getState().toast?.message).toBe('The mission owner stopped location sharing for everyone.');
    await fireEvent(card.getByLabelText('Your location'), 'valueChange', true);
    expect(useLocationSharing.getState().byMission[M]).toEqual({ on: true, ackStop: stop, lastStop: stop });
    await act(async () => {});
    expect(card.getByLabelText('Your location').props.value).toBe(true);
  });

  it('is not there for a mission not shared (a personal one)', async () => {
    const ctx = makeTestContext({ synced: true, allShared: false });
    await ctx.db.execute('INSERT INTO missions (id, name, created_at, updated_at) VALUES (?, ?, 1, 1)', [M, 'Op Northfield']);
    signIn(ME);
    useAccount.setState((st) => ({ user: st.user && { ...st.user, live_locations: true } }));
    await openTeam(ctx);
    await screen.findByRole('button', { name: 'Start sharing' });
    expect(screen.queryByTestId('team-your-location')).toBeNull();
  });

  it('is not there while live locations are off for the account (nothing is shared)', async () => {
    await openTeam(await sharedMission('member'));
    await screen.findByTestId('team-members');
    expect(screen.queryByTestId('team-your-location')).toBeNull();
  });

  describe("Stop everyone's location sharing (the owner)", () => {
    const STOP = "Stop everyone's location sharing";
    it('asks first, with the exact copy, then stops it and says so in a toast', async () => {
      await openTeam(await asLive('owner'));
      await fireEvent.press(await screen.findByRole('button', { name: STOP }));
      expect(mockRouter.push).toHaveBeenCalledWith({ pathname: CONFIRM_ROUTE, params: { missionId: M, kind: 'stop_locations', name: 'Op Northfield' } });
      expect(await screen.findByText("Stop everyone's location sharing?")).toBeTruthy();
      expect(screen.getByText("Everyone's location sharing in Op Northfield will turn off. They can turn it back on themselves.")).toBeTruthy();
      expect(api.stopLocationsOnServer).not.toHaveBeenCalled();
      await fireEvent.press(screen.getByLabelText('Stop sharing'));
      await waitFor(() => expect(api.stopLocationsOnServer).toHaveBeenCalledWith(M));
      await waitFor(() => expect(screen.queryByText("Stop everyone's location sharing?")).toBeNull());
      expect(useToast.getState().toast?.message).toBe("Everyone's location sharing is off.");
      expect(useToast.getState().toast?.kind).toBe('info');
    });

    it('a failure shows under the points, with what to do, and the sheet stays', async () => {
      jest.mocked(api.stopLocationsOnServer).mockResolvedValueOnce({ ok: false, error: { code: 'offline', message: 'No connection.' } });
      await openTeam(await asLive('owner'));
      await fireEvent.press(await screen.findByRole('button', { name: STOP }));
      await fireEvent.press(await screen.findByLabelText('Stop sharing'));
      expect(await screen.findByText("You're offline, so nothing was sent. Connect to the internet, then tap Stop sharing again.")).toBeTruthy();
      expect(screen.getByText("Stop everyone's location sharing?")).toBeTruthy();
    });

    it('sits in Mission settings, with Learn more, which opens its sheet', async () => {
      await openTeam(await asLive('owner'));
      const settings = within(await screen.findByTestId('team-settings'));
      // Red outline on a raised fill, a step lighter than its card (the design system's danger-outline button).
      expect((await settings.findByRole('button', { name: STOP })).props.className).toContain('bg-surface-raised');
      await fireEvent.press(settings.getByRole('button', { name: 'Learn more' }));
      expect(mockRouter.push).toHaveBeenCalledWith('/team/stop-help');
    });

    it('is not there for a member', async () => {
      await openTeam(await asLive('member'));
      await screen.findByTestId('team-members');
      expect(screen.queryByRole('button', { name: STOP })).toBeNull();
      expect(screen.queryByRole('button', { name: 'Learn more' })).toBeNull();
    });

    it.each(['not_started', 'ended', 'stopped'] as const)('is not there while the mission is not sharing (%s): no location is sent or kept then', async (run) => {
      await openTeam(await asLive('owner', run));
      await screen.findByTestId('team-members');
      expect(screen.queryByRole('button', { name: STOP })).toBeNull();
      expect(screen.queryByRole('button', { name: 'Learn more' })).toBeNull();
    });

    it('goes when sharing ends while Team is open', async () => {
      const ctx = await asLive('owner');
      await openTeam(ctx);
      await screen.findByRole('button', { name: STOP });
      await act(async () => setRun(ctx.db, M, 'ended'));
      await waitFor(() => expect(screen.queryByRole('button', { name: STOP })).toBeNull());
    });

    it('is not there while live locations are off for the account', async () => {
      await openTeam(await sharedMission('owner'));
      await screen.findByTestId('team-members');
      expect(screen.queryByRole('button', { name: STOP })).toBeNull();
    });
  });
});
