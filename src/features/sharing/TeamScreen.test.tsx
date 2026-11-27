import { act, fireEvent, screen, waitFor, within } from '@testing-library/react-native';

import type { components } from '@/lib/api/schema';
import type { AppDb } from '@/lib/db/app-db';
import { makeTestContext } from '@/lib/db/test-database';
import { DEFAULT_ACCOUNT, useAccount } from '@/stores/account';
import { DEFAULT_PHONE_ACCOUNTS, usePhoneAccounts } from '@/stores/phone-accounts';
import { useToast } from '@/stores/toast';
import { CommandContextProvider } from '@/lib/db/command-context-provider';
import { renderWithProviders } from '@/test-utils/render';
import { ThemeProvider } from '@/theme/ThemeProvider';

import * as api from './api';
import { CALLSIGN_REQUIRED } from './api';
import { copyId } from './copy-mission';
import { TeamScreen } from './TeamScreen';
import { openScanner } from './open-scanner';

const mockRouter = { push: jest.fn(), replace: jest.fn(), dismissTo: jest.fn(), back: jest.fn(), canGoBack: () => true };
let mockFocused = true;
jest.mock('expo-router', () => ({ useRouter: () => mockRouter, useIsFocused: () => mockFocused }));
jest.mock('./open-scanner', () => ({ openScanner: jest.fn() }));
jest.mock('./api', () => {
  const actual = jest.requireActual('./api');
  const ok = (value: unknown) => jest.fn(async () => ({ ok: true, value }));
  return {
    ...actual,
    getJoinCode: ok('join-code-0123456789ab'),
    resetJoinCode: ok('join-code-new-456789ab'),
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
  };
});

const M = '01111111-1111-4111-8111-111111111111';
const ME = 'MEME-2345';
const OWNER = 'RAVN-2345';
const BRAVO = 'BRAV-2345';
const DAY = 86_400_000;

type User = components['schemas']['User'];
const user = (publicId: string): User => ({
  id: 'u-me',
  email: 'me@test',
  email_confirmed: true,
  public_id: publicId,
  date_joined: '2026-01-01T00:00:00Z',
  subscription: { plan: 'team', source: 'dev', expires_at: new Date(Date.now() + DAY).toISOString() } as User['subscription'],
  subscription_ended_at: null,
});

/** Signed in and subscribed as `publicId`: the open account's file syncs. */
function signIn(publicId = ME) {
  useAccount.setState({ user: user(publicId) });
  usePhoneAccounts.setState({ accounts: [{ userId: 'u-me', publicId, callsign: 'ME', email: 'me@test', file: 'me.db' }], openUserId: 'u-me' });
}

/** Writes rows as the sync service does: straight into the synced tables' storage. */
async function serverMission(db: AppDb, membersCanInvite: number, owner: string) {
  const data = { name: 'Op Northfield', created_at: 1, updated_at: 1, members_can_invite: membersCanInvite, owner_public_id: owner };
  await db.execute('INSERT OR REPLACE INTO ps_data__synced_missions (id, data) VALUES (?, ?)', [M, JSON.stringify(data)]);
}
async function serverMember(db: AppDb, publicId: string, callsign: string, isOwner: boolean, joinedAt: string) {
  const data = { mission_id: M, public_id: publicId, callsign, is_owner: isOwner ? 1 : 0, state: 'active', departure_reason: '', joined_at: joinedAt };
  await db.execute('INSERT OR REPLACE INTO ps_data__synced_mission_members (id, data) VALUES (?, ?)', [`r-${publicId}`, JSON.stringify(data)]);
}

/** Op Northfield, shared: RAVEN owns it, K9-BRAVO is a member. `me` says which of them this phone is. */
async function sharedMission(me: 'owner' | 'member', membersCanInvite = 0) {
  const ctx = makeTestContext({ synced: true });
  await serverMission(ctx.db, membersCanInvite, OWNER);
  await serverMember(ctx.db, OWNER, 'RAVEN', true, '2026-11-20T00:00:00Z');
  await serverMember(ctx.db, BRAVO, 'K9-BRAVO', false, '2026-11-21T00:00:00Z');
  signIn(me === 'owner' ? OWNER : BRAVO);
  return ctx;
}

/** Renders Team again (its providers too), as when its focus changes. */
async function rerenderTeam(view: Awaited<ReturnType<typeof renderWithProviders>>) {
  await view.rerender(
    <CommandContextProvider value={view.ctx}>
      <ThemeProvider theme="dark">
        <TeamScreen missionId={M} />
      </ThemeProvider>
    </CommandContextProvider>,
  );
}

async function openTeam(ctx: ReturnType<typeof makeTestContext>) {
  const view = await renderWithProviders(<TeamScreen missionId={M} />, ctx);
  await screen.findByTestId('team-mission-name');
  return view;
}

const REQUEST = { id: '0aaaaaaa-1111-4111-8111-111111111111', public_id: 'KNAL-2345', callsign: 'K9-ALPHA', created_at: '2026-11-24T00:00:00Z' };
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
  mockFocused = true;
  useAccount.setState(DEFAULT_ACCOUNT);
  usePhoneAccounts.setState(DEFAULT_PHONE_ACCOUNTS);
  useToast.setState({ toast: null });
  jest.mocked(api.listJoinRequests).mockResolvedValue({ ok: true, value: [REQUEST] });
  jest.mocked(api.listMissionInvites).mockResolvedValue({ ok: true, value: [INVITE] });
});

/** Opens the mission code popup and waits for the code. */
const openCode = async () => {
  await fireEvent.press(await screen.findByLabelText('Show mission code'));
  expect(await screen.findByTestId('team-qr')).toBeTruthy();
};
/** Closes it (the sheet slides away before it goes). */
const closeCode = async () => {
  await fireEvent.press(within(screen.getByTestId('mission-code-sheet')).getByLabelText('Close'));
  await waitFor(() => expect(screen.queryByTestId('mission-code-sheet')).toBeNull());
};

describe('TeamScreen', () => {
  it('is a full screen titled Team, with Back and the mission it manages', async () => {
    await openTeam(await sharedMission('member'));

    expect(screen.getByRole('header', { name: 'Team' })).toBeTruthy();
    expect(screen.getByTestId('team-mission-name')).toHaveTextContent('Op Northfield');
    await fireEvent.press(screen.getByLabelText('Back'));
    expect(mockRouter.back).toHaveBeenCalledTimes(1);
  });

  it('back on top from the scanner: asks for the invites at once, saying so while it does, and shows the new one', async () => {
    jest.mocked(api.listMissionInvites).mockResolvedValue({ ok: true, value: [] });
    const view = await openTeam(await sharedMission('owner'));
    await waitFor(() => expect(api.listMissionInvites).toHaveBeenCalledTimes(1));
    expect(screen.queryByTestId('team-invites-updating')).toBeNull();

    mockFocused = false;
    await rerenderTeam(view);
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

  it('pulls to refresh requests, invites and the code', async () => {
    await openTeam(await sharedMission('owner'));
    await waitFor(() => expect(api.listJoinRequests).toHaveBeenCalledTimes(1));

    await act(async () => screen.getByTestId('team-scroll').props.refreshControl.props.onRefresh());
    await waitFor(() => expect(api.listJoinRequests).toHaveBeenCalledTimes(2));
    expect(api.listMissionInvites).toHaveBeenCalledTimes(2);
  });

  it('owner sees the code with Reset, the switch, requests, members with Remove / Force remove, invites and Invite', async () => {
    await openTeam(await sharedMission('owner'));

    await openCode();
    expect(screen.getByLabelText('Reset code')).toBeTruthy();
    await closeCode();
    expect(screen.getByLabelText('Members can invite')).toBeTruthy();

    const requests = within(await screen.findByTestId('team-requests'));
    expect(requests.getByText('K9-ALPHA')).toBeTruthy();
    expect(requests.getByLabelText('Approve K9-ALPHA')).toBeTruthy();
    expect(requests.getByLabelText('Decline K9-ALPHA')).toBeTruthy();

    const members = within(screen.getByTestId('team-members'));
    expect(members.getByText('RAVEN')).toBeTruthy();
    expect(members.getByText('OWNER')).toBeTruthy();
    expect(members.getByText('YOU')).toBeTruthy();
    expect(members.getByText('K9-BRAVO')).toBeTruthy();
    expect(members.queryByLabelText('More for RAVEN')).toBeNull();
    await fireEvent.press(members.getByLabelText('More for K9-BRAVO'));
    expect(screen.getByLabelText('Remove K9-BRAVO')).toBeTruthy();
    expect(screen.getByLabelText('Force remove K9-BRAVO')).toBeTruthy();

    const invites = within(screen.getByTestId('team-invites'));
    expect(invites.getByText('HAWK')).toBeTruthy();
    expect(invites.getByLabelText('Cancel invite to HAWK')).toBeTruthy();

    expect(screen.getByLabelText('Invite by scanning a code')).toBeTruthy();
    expect(screen.getByLabelText('Invite by ID')).toBeTruthy();
    expect(api.listJoinRequests).toHaveBeenCalledWith(M);
    expect(api.listMissionInvites).toHaveBeenCalledWith(M);
  });

  it('hides approver controls when switch is off', async () => {
    await openTeam(await sharedMission('member', 0));

    await openCode();
    expect(screen.queryByLabelText('Reset code')).toBeNull();
    await closeCode();
    expect(screen.getByText('RAVEN')).toBeTruthy();
    expect(screen.getByText('K9-BRAVO')).toBeTruthy();
    expect(screen.getByLabelText('Members can invite: off')).toBeTruthy();
    expect(screen.queryByLabelText('Reset code')).toBeNull();
    expect(screen.queryByLabelText('Members can invite')).toBeNull();
    expect(screen.queryByTestId('team-requests')).toBeNull();
    expect(screen.queryByTestId('team-invites')).toBeNull();
    expect(screen.queryByLabelText('Invite by scanning a code')).toBeNull();
    expect(screen.queryByLabelText(/^More for/)).toBeNull();
    expect(api.listJoinRequests).not.toHaveBeenCalled();
    expect(api.listMissionInvites).not.toHaveBeenCalled();
  });

  it('member with the switch on sees requests and Invite, but not Reset, the switch or Remove', async () => {
    await openTeam(await sharedMission('member', 1));

    expect(await screen.findByTestId('team-requests')).toBeTruthy();
    expect(screen.getByLabelText('Approve K9-ALPHA')).toBeTruthy();
    expect(screen.getByLabelText('Invite by scanning a code')).toBeTruthy();
    expect(screen.getByLabelText('Members can invite: on')).toBeTruthy();
    expect(screen.queryByLabelText('Reset code')).toBeNull();
    expect(screen.queryByLabelText(/^More for/)).toBeNull();
  });

  it('the switch going off while open hides the approver controls', async () => {
    const ctx = await sharedMission('member', 1);
    await openTeam(ctx);
    expect(await screen.findByTestId('team-requests')).toBeTruthy();

    await act(async () => serverMission(ctx.db, 0, OWNER));
    await waitFor(() => expect(screen.queryByTestId('team-requests')).toBeNull());
    expect(screen.queryByLabelText('Invite by scanning a code')).toBeNull();
  });

  it('Force remove asks first, with the exact copy, then removes with force', async () => {
    await openTeam(await sharedMission('owner'));
    await fireEvent.press(await screen.findByLabelText('More for K9-BRAVO'));
    await fireEvent.press(screen.getByLabelText('Force remove K9-BRAVO'));

    expect(screen.getByText('Remove K9-BRAVO and delete Op Northfield from their phone?')).toBeTruthy();
    expect(api.removeMember).not.toHaveBeenCalled();
    await fireEvent.press(screen.getByLabelText('Force remove'));
    await waitFor(() => expect(api.removeMember).toHaveBeenCalledWith(M, BRAVO, true));
  });

  it('Force remove of someone already gone closes the confirm and says so in a toast', async () => {
    jest.mocked(api.removeMember).mockResolvedValueOnce({ ok: false, error: { code: 'not_found', message: 'Not found.' } });
    await openTeam(await sharedMission('owner'));
    await fireEvent.press(await screen.findByLabelText('More for K9-BRAVO'));
    await fireEvent.press(screen.getByLabelText('Force remove K9-BRAVO'));
    await fireEvent.press(screen.getByLabelText('Force remove'));
    await waitFor(() => expect(screen.queryByText('Remove K9-BRAVO and delete Op Northfield from their phone?')).toBeNull());
    expect(useToast.getState().toast).toMatchObject({ message: "They're no longer in this mission. There's nothing else to do." });
  });

  it('a member with no callsign is shown, and named in Force remove, by public ID', async () => {
    const ctx = await sharedMission('owner');
    await serverMember(ctx.db, OWNER, '', true, '2026-11-20T00:00:00Z');
    await serverMember(ctx.db, BRAVO, '', false, '2026-11-21T00:00:00Z');
    await openTeam(ctx);

    const members = within(await screen.findByTestId('team-members'));
    expect(await members.findByText(OWNER)).toBeTruthy();
    expect(members.getByText(BRAVO)).toBeTruthy();
    await fireEvent.press(members.getByLabelText(`More for ${BRAVO}`));
    await fireEvent.press(screen.getByLabelText(`Force remove ${BRAVO}`));
    expect(screen.getByText(`Remove ${BRAVO} and delete Op Northfield from their phone?`)).toBeTruthy();
  });

  /** The token the last leave sent. */
  const sentToken = () => jest.mocked(api.leaveMission).mock.calls.at(-1)![1];

  it('Leave (members only) asks first, with the exact copy and three choices; Keep a copy copies, leaves, and opens the copy', async () => {
    const ctx = await sharedMission('member');
    await openTeam(ctx);
    await fireEvent.press(await screen.findByLabelText('Leave mission'));

    expect(screen.getByText('Leave Op Northfield?')).toBeTruthy();
    expect(screen.getByText("You won't see your team's changes any more.")).toBeTruthy();
    expect(screen.getByLabelText('Leave without a copy')).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Cancel' })).toBeTruthy();
    expect(api.leaveMission).not.toHaveBeenCalled();
    await fireEvent.press(screen.getByLabelText('Keep a copy'));

    await waitFor(() => expect(api.leaveMission).toHaveBeenCalledWith(M, expect.any(String), true));
    const copy = await copyId('departure', BRAVO, M, sentToken());
    await waitFor(() => expect(mockRouter.push).toHaveBeenCalledWith({ pathname: '/missions/[missionId]', params: { missionId: copy } }));
    expect(mockRouter.dismissTo).toHaveBeenCalledWith('/');
    expect(mockRouter.dismissTo.mock.invocationCallOrder[0]).toBeLessThan(mockRouter.push.mock.invocationCallOrder[0]);
    expect(await ctx.db.getOptional('SELECT name FROM missions WHERE id = ?', [copy])).toEqual({ name: 'Op Northfield' });
  });

  it('Leave without a copy makes none, leaves, and goes to the Missions list', async () => {
    const ctx = await sharedMission('member');
    await openTeam(ctx);
    await fireEvent.press(await screen.findByLabelText('Leave mission'));
    await fireEvent.press(screen.getByLabelText('Leave without a copy'));

    await waitFor(() => expect(mockRouter.dismissTo).toHaveBeenCalledWith('/'));
    expect(mockRouter.push).not.toHaveBeenCalled();
    expect(api.leaveMission).toHaveBeenCalledWith(M, expect.any(String), false);
    expect(await ctx.db.getAll('SELECT id FROM missions WHERE created_by = ?', [BRAVO])).toEqual([]);
  });

  it('Leave offline says so and makes no copy', async () => {
    const ctx = await sharedMission('member');
    jest.mocked(api.reachServer).mockResolvedValueOnce({ ok: false, error: { code: 'offline', message: 'No connection. Try again.' } });
    await openTeam(ctx);
    await fireEvent.press(await screen.findByLabelText('Leave mission'));
    await fireEvent.press(screen.getByLabelText('Keep a copy'));

    expect(await screen.findByText("You're offline, so you're still in Op Northfield. Connect to the internet, then tap Leave again.")).toBeTruthy();
    expect(api.leaveMission).not.toHaveBeenCalled();
    expect(await ctx.db.getAll('SELECT id FROM missions WHERE created_by = ?', [BRAVO])).toEqual([]);
  });

  it('Leave refused after the copy keeps the copy and says what to do', async () => {
    const ctx = await sharedMission('member');
    jest.mocked(api.leaveMission).mockResolvedValueOnce({ ok: false, error: { code: 'owner_cannot_leave', message: "The owner can't leave; delete the mission instead." } });
    await openTeam(ctx);
    await fireEvent.press(await screen.findByLabelText('Leave mission'));
    await fireEvent.press(screen.getByLabelText('Keep a copy'));

    expect(
      await screen.findByText(
        "Leaving Op Northfield didn't work, so you're still in the shared mission. Your copy is kept on this phone. You own this mission, so you can't leave it. Delete it from your Missions list instead.",
      ),
    ).toBeTruthy();
    expect(mockRouter.dismissTo).not.toHaveBeenCalled();
    expect(await ctx.db.getOptional('SELECT 1 AS n FROM missions WHERE id = ?', [await copyId('departure', BRAVO, M, sentToken())])).toEqual({ n: 1 });
  });

  it("Leave answered not_found (no longer in it): the dialog closes, a toast says so, and Team goes to the Missions list", async () => {
    const ctx = await sharedMission('member');
    jest.mocked(api.leaveMission).mockResolvedValueOnce({ ok: false, error: { code: 'not_found', message: 'Not found.' } });
    await openTeam(ctx);
    await fireEvent.press(await screen.findByLabelText('Leave mission'));
    await fireEvent.press(screen.getByLabelText('Keep a copy'));

    await waitFor(() => expect(mockRouter.dismissTo).toHaveBeenCalledWith('/'));
    expect(mockRouter.push).not.toHaveBeenCalled();
    expect(useToast.getState().toast).toMatchObject({
      message:
        "You're no longer in Op Northfield, so there was nothing to leave: an earlier Leave may have gone through, or you left or were removed on another phone. Your copy is kept on this phone. Op Northfield is off your Missions list now; there's nothing else to do.",
    });
    expect(screen.queryByText('Leave Op Northfield?')).toBeNull();
    expect(api.leaveMission).toHaveBeenCalledTimes(1);
  });

  it('a Leave that throws says so, and Leave can be tapped again', async () => {
    const ctx = await sharedMission('member');
    const error = jest.spyOn(console, 'error').mockImplementation(() => {});
    jest.mocked(api.reachServer).mockRejectedValueOnce(new Error('boom'));
    await openTeam(ctx);
    await fireEvent.press(await screen.findByLabelText('Leave mission'));
    await fireEvent.press(screen.getByLabelText('Keep a copy'));

    expect(
      await screen.findByText("Something went wrong while leaving Op Northfield, so it may not have finished. If Op Northfield is still on your Missions list, tap Leave again."),
    ).toBeTruthy();
    await fireEvent.press(screen.getByLabelText('Keep a copy'));
    await waitFor(() => expect(api.leaveMission).toHaveBeenCalledTimes(1));
    expect(api.reachServer).toHaveBeenCalledTimes(2);
    error.mockRestore();
  });

  it("the mission code opens in a popup under the mission's name, and a tap outside closes it", async () => {
    await openTeam(await sharedMission('member'));
    expect(screen.queryByTestId('team-qr')).toBeNull();
    await openCode();
    const sheet = within(screen.getByTestId('mission-code-sheet'));
    expect(sheet.getByText('Op Northfield')).toBeTruthy();
    expect(sheet.getByText('Scan in RTAP to request to join')).toBeTruthy();
    expect(sheet.getByText("Turn your screen brightness up if it won't scan.")).toBeTruthy();
    // Hidden from screen readers (the sheet is modal; they use Close), but a finger can tap it.
    await fireEvent.press(screen.getByTestId('mission-code-backdrop', { includeHiddenElements: true }));
    await waitFor(() => expect(screen.queryByTestId('mission-code-sheet')).toBeNull());
  });

  it('the owner has no Leave', async () => {
    await openTeam(await sharedMission('owner'));
    await screen.findByTestId('team-members');
    expect(screen.queryByLabelText('Leave mission')).toBeNull();
  });

  it('Remove removes without force', async () => {
    await openTeam(await sharedMission('owner'));
    await fireEvent.press(await screen.findByLabelText('More for K9-BRAVO'));
    await fireEvent.press(screen.getByLabelText('Remove K9-BRAVO'));
    await waitFor(() => expect(api.removeMember).toHaveBeenCalledWith(M, BRAVO, false));
  });

  it('Reset code asks first, with the exact copy, then shows the new code', async () => {
    await openTeam(await sharedMission('owner'));
    await openCode();
    await fireEvent.press(screen.getByLabelText('Reset code'));

    expect(screen.getByText('Reset the code? The old code stops working.')).toBeTruthy();
    expect(api.resetJoinCode).not.toHaveBeenCalled();
    await fireEvent.press(screen.getByLabelText('Reset'));
    await waitFor(() => expect(api.resetJoinCode).toHaveBeenCalledWith(M));
    await waitFor(() => expect(screen.queryByText('Reset the code? The old code stops working.')).toBeNull());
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
    await fireEvent(await screen.findByLabelText('Members can invite'), 'valueChange', true);
    await waitFor(() => expect(api.setMembersCanInvite).toHaveBeenCalledWith(M, true));
  });

  it('Invite by scanning opens the scanner for a person code', async () => {
    await openTeam(await sharedMission('owner'));
    await fireEvent.press(await screen.findByLabelText('Invite by scanning a code'));
    expect(openScanner).toHaveBeenCalledWith('person', M);
  });

  it('typed-ID invite trims and uppercases, then sends inviteUser', async () => {
    await openTeam(await sharedMission('owner'));
    await fireEvent.press(await screen.findByLabelText('Invite by ID'));
    const sheet = within(screen.getByTestId('invite-id-sheet'));
    expect(sheet.getByText('Op Northfield')).toBeTruthy();
    expect(sheet.getByText("Ask them for it — it's on their Account screen, under Public ID.")).toBeTruthy();
    await fireEvent.changeText(screen.getByLabelText('Public ID'), '  hawk-2345 ');
    await fireEvent.press(screen.getByLabelText('Send invite'));
    await waitFor(() => expect(api.inviteUser).toHaveBeenCalledWith(M, 'HAWK-2345'));
    // Sent: the popup closes and Team toasts.
    await waitFor(() => expect(screen.queryByTestId('invite-id-sheet')).toBeNull());
    expect(useToast.getState().toast).toMatchObject({ message: 'Invite sent to HAWK-2345' });
  });

  it('a typed ID that is not a public ID sends nothing', async () => {
    await openTeam(await sharedMission('owner'));
    await fireEvent.press(await screen.findByLabelText('Invite by ID'));
    await fireEvent.changeText(screen.getByLabelText('Public ID'), 'nope');
    await fireEvent.press(screen.getByLabelText('Send invite'));
    expect(await screen.findByText(/isn't a public ID/)).toBeTruthy();
    expect(api.inviteUser).not.toHaveBeenCalled();
  });

  it('callsign_required shows the callsign message', async () => {
    jest.mocked(api.inviteUser).mockResolvedValueOnce({ ok: false, error: { code: 'callsign_required', message: 'server text' } });
    await openTeam(await sharedMission('owner'));
    await fireEvent.press(await screen.findByLabelText('Invite by ID'));
    await fireEvent.changeText(screen.getByLabelText('Public ID'), 'HAWK-2345');
    await fireEvent.press(screen.getByLabelText('Send invite'));
    expect(await screen.findByText(CALLSIGN_REQUIRED)).toBeTruthy();
    // Refused: it says why in place of the hint, and stays open with what was typed.
    expect(screen.queryByText(/Ask them for it/)).toBeNull();
    expect(screen.getByLabelText('Public ID').props.value).toBe('HAWK-2345');
  });

  it("a join code that won't load says why, with Try again instead of a spinner forever; Try again loads it", async () => {
    jest.mocked(api.getJoinCode).mockResolvedValueOnce({ ok: false, error: { code: 'offline', message: 'No connection. Try again.' } });
    await openTeam(await sharedMission('member'));
    expect(await screen.findByText("Couldn't load the mission code. You're offline. Connect to the internet, then tap Try again.")).toBeTruthy();
    await fireEvent.press(screen.getByLabelText('Show mission code'));
    expect(screen.queryByTestId('team-code-loading')).toBeNull();
    expect(screen.getByTestId('team-code-failed')).toBeTruthy();
    await fireEvent.press(within(screen.getByTestId('mission-code-sheet')).getByRole('button', { name: 'Try again' }));
    expect(await screen.findByTestId('team-qr')).toBeTruthy();
    expect(screen.queryByText(/Couldn't load/)).toBeNull();
  });

  it("requests and invites that won't load say so, with Try again", async () => {
    jest.mocked(api.listJoinRequests).mockResolvedValueOnce({ ok: false, error: { code: 'unknown', message: 'Something went wrong. Try again.' } });
    await openTeam(await sharedMission('owner'));
    expect(
      await screen.findByText("Couldn't load join requests and invites. Something went wrong on the server. Wait a moment, then tap Try again."),
    ).toBeTruthy();
    await fireEvent.press(screen.getByRole('button', { name: 'Try again' }));
    await waitFor(() => expect(screen.queryByText(/Couldn't load/)).toBeNull());
  });

  it('refreshes requests and invites every 15 s while open', async () => {
    jest.useFakeTimers({ doNotFake: ['nextTick', 'setImmediate'] });
    try {
      await openTeam(await sharedMission('owner'));
      await waitFor(() => expect(api.listJoinRequests).toHaveBeenCalledTimes(1));
      await act(async () => jest.advanceTimersByTime(15_000));
      await waitFor(() => expect(api.listJoinRequests).toHaveBeenCalledTimes(2));
      expect(api.listMissionInvites).toHaveBeenCalledTimes(2);
    } finally {
      jest.useRealTimers();
    }
  });

  it('a file that does not sync says why and how to fix it, instead of the controls', async () => {
    const ctx = makeTestContext({ synced: false });
    await ctx.db.execute('INSERT INTO missions (id, name, created_at, updated_at) VALUES (?, ?, 1, 1)', [M, 'Op Northfield']);
    await openTeam(ctx);

    expect(screen.getByText('This mission stays on this device. Sign in and subscribe to sync it with your team.')).toBeTruthy();
    expect(screen.queryByTestId('team-qr')).toBeNull();
    expect(screen.queryByLabelText('Invite by scanning a code')).toBeNull();
    expect(api.getJoinCode).not.toHaveBeenCalled();
  });

  it("another account's missions open while signed in and subscribed: says why it doesn't sync and what to do", async () => {
    const ctx = makeTestContext({ synced: false });
    await ctx.db.execute('INSERT INTO missions (id, name, created_at, updated_at) VALUES (?, ?, 1, 1)', [M, 'Op Northfield']);
    useAccount.setState({ user: user(ME) });
    usePhoneAccounts.setState({ accounts: [{ userId: 'u-other', publicId: OWNER, callsign: 'RAVEN', email: 'raven@test', file: 'raven.db' }], openUserId: 'u-other' });
    await openTeam(ctx);

    expect(
      screen.getByText("This mission is in another account's missions on this phone, so it stays on this device. Sign in to that account to sync and share it."),
    ).toBeTruthy();
  });

  it('a mission not uploaded yet in a syncing file: the owner view says it syncs first', async () => {
    const ctx = makeTestContext({ synced: true });
    await serverMission(ctx.db, 0, ME);
    signIn(ME);
    await openTeam(ctx);

    expect(screen.getByText("This mission hasn't uploaded yet, so it can't be shared. Stay connected; sharing starts once it has uploaded.")).toBeTruthy();
    expect(screen.queryByTestId('team-qr')).toBeNull();
    expect(api.getJoinCode).not.toHaveBeenCalled();
  });
});
