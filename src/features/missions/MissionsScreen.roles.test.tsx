import { act, fireEvent, screen, waitFor, within } from '@testing-library/react-native';

import * as sharingApi from '@/features/sharing/api';
import { CALLSIGN_REQUIRED } from '@/features/sharing/api';
import { END_CONFIRM, LOCKED_MESSAGE, lockedTitle, noMissionsOfKind } from '@/features/sharing/messages';
import { useMissionIntent } from '@/features/sharing/mission-intent';
import { setRun } from '@/features/sharing/team-fixtures';
import type { components } from '@/lib/api/schema';
import type { AppDb } from '@/lib/db/app-db';
import { makeTestContext } from '@/lib/db/test-database';
import { DEFAULT_ACCOUNT, useAccount } from '@/stores/account';
import { useInvitesStore } from '@/stores/invites';
import { useLockedMission } from '@/stores/locked-mission';
import { DEFAULT_PROFILE, useProfile } from '@/stores/profile';
import { DEFAULT_SETTINGS, useSettings } from '@/stores/settings';
import { useToast } from '@/stores/toast';
import { renderWithProviders } from '@/test-utils/render';

import { createMission } from './commands';
import { MissionsScreen } from './MissionsScreen';

const mockRouter = { push: jest.fn(), replace: jest.fn(), back: jest.fn(), canGoBack: jest.fn(() => true) };
jest.mock('expo-router', () => ({
  useRouter: () => mockRouter,
  useIsFocused: () => true,
  useFocusEffect: (effect: () => void) => (jest.requireActual('react') as typeof import('react')).useEffect(effect, [effect]),
}));
jest.mock('@/features/sharing/open-scanner', () => ({ openScanner: jest.fn() }));
jest.mock('@/features/sharing/api', () => ({
  ...jest.requireActual('@/features/sharing/api'),
  myInvites: jest.fn(async () => ({ ok: true, value: [] })),
  myRequests: jest.fn(async () => ({ ok: true, value: [] })),
  leaveMission: jest.fn(async () => ({ ok: true, value: undefined })),
  endMissionOnServer: jest.fn(async () => ({
    ok: true,
    value: { state: 'ended', running: false, started_at: null, ended_at: null, runs_until: null, players: 2, seats: 9, op_pass_expires_at: null, op_pass_plan: null, op_pass_ends_sharing: false },
  })),
  reachServer: jest.fn(async () => ({ ok: true, value: undefined })),
}));
/** Whether the shared missions run, as synced. */
const mockRunning = { value: true };

const consoleError = console.error;
beforeAll(() => {
  jest.spyOn(console, 'error').mockImplementation((...args: unknown[]) => {
    if (typeof args[0] === 'string' && args[0].includes('Some of the callbacks in the gesture are worklets')) return;
    consoleError(...args);
  });
});

const ME = 'MEME-2345';
const OWNER = 'RAVN-2345';
type User = components['schemas']['User'];

beforeEach(() => {
  jest.clearAllMocks();
  useSettings.setState(DEFAULT_SETTINGS);
  useProfile.setState({ ...DEFAULT_PROFILE, callsignPrompted: true });
  useToast.setState({ toast: null });
  useInvitesStore.setState({ invites: [], requests: [] });
  useLockedMission.setState({ missionId: null });
  useAccount.setState({
    ...DEFAULT_ACCOUNT,
    user: { id: 'u-me', email: 'me@test', email_confirmed: true, public_id: ME, date_joined: '2026-01-01T00:00:00Z', subscription: null, op_passes: [] } as unknown as User,
  });
});

async function member(db: AppDb, missionId: string, publicId: string, isOwner: boolean, state = 'active') {
  const data = { mission_id: missionId, public_id: publicId, callsign: publicId, is_owner: isOwner ? 1 : 0, state, departure_reason: '', joined_at: '2026-11-20T00:00:00Z' };
  await db.execute('INSERT OR REPLACE INTO ps_data__synced_mission_members (id, data) VALUES (?, ?)', [`${missionId}-${publicId}`, JSON.stringify(data)]);
}

/** Op Shared (RAVEN's, this account a member), Op Mine (this account's, shared), Op Local (not shared), Op Gone (departing). */
async function setup() {
  const ctx = makeTestContext({ synced: true });
  const ids: Record<string, string> = {};
  for (const name of ['Op Shared', 'Op Mine', 'Op Local', 'Op Gone', 'Op Solo']) {
    const r = await createMission(ctx, { name });
    if (!r.ok) throw new Error('setup');
    ids[name] = r.value.id;
  }
  await member(ctx.db, ids['Op Shared'], OWNER, true);
  await member(ctx.db, ids['Op Shared'], ME, false);
  await member(ctx.db, ids['Op Mine'], ME, true);
  await member(ctx.db, ids['Op Mine'], OWNER, false);
  // Uploaded, with only this account in it: not shared with anyone yet.
  await member(ctx.db, ids['Op Solo'], ME, true);
  await member(ctx.db, ids['Op Gone'], OWNER, true);
  await member(ctx.db, ids['Op Gone'], ME, false, 'departing');
  for (const id of Object.values(ids)) await setRun(ctx.db, id, mockRunning.value ? 'running' : 'ended');
  await renderWithProviders(<MissionsScreen />, ctx);
  await screen.findByLabelText('Open Op Shared');
  // The roles arrive with the members query.
  await waitFor(() => expect(screen.getByLabelText('Leave Op Shared')).toBeTruthy());
  return { ctx, ids };
}

const actionsOf = (name: string) => (screen.getByLabelText(`Open ${name}`).props.accessibilityActions ?? []).map((a: { name: string }) => a.name);

describe('MissionsScreen: what each role may do to a mission', () => {
  it("a member's mission offers Leave, not Delete, and no Rename", async () => {
    await setup();
    expect(screen.queryByLabelText('Delete Op Shared')).toBeNull();
    expect(screen.queryByLabelText('Edit Op Shared')).toBeNull();
    expect(actionsOf('Op Shared')).toEqual(['leave', 'more']);
  });

  it('the owner and a local mission keep Edit and Delete', async () => {
    await setup();
    for (const name of ['Op Mine', 'Op Local']) {
      expect(screen.getByLabelText(`Edit ${name}`)).toBeTruthy();
      expect(screen.getByLabelText(`Delete ${name}`)).toBeTruthy();
      expect(screen.queryByLabelText(`Leave ${name}`)).toBeNull();
      expect(actionsOf(name)).toEqual(['rename', 'delete', 'more']);
    }
  });

  it('a departing mission offers neither', async () => {
    await setup();
    for (const label of ['Edit', 'Delete', 'Leave']) expect(screen.queryByLabelText(`${label} Op Gone`)).toBeNull();
    expect(actionsOf('Op Gone')).toEqual(['more']);
  });

  it('shared cards say who hosts and the members: You host, or Host and their callsign; a mission only here has neither', async () => {
    await setup();
    const members = (name: string) => within(screen.getByLabelText(`Open ${name}`)).queryByTestId('mission-card-members');
    await waitFor(() => expect(members('Op Shared')).not.toBeNull());
    expect(within(members('Op Shared')!).getByText(OWNER)).toBeTruthy();
    expect(within(members('Op Shared')!).getByText(/^Host /)).toBeTruthy();
    expect(within(members('Op Mine')!).getByText(/You host/)).toBeTruthy();
    expect(within(members('Op Mine')!).getByTestId('mission-card-seats').props.children).toBe('2');
    expect(members('Op Solo')).not.toBeNull();
    expect(members('Op Local')).toBeNull();
  });

  it('Leave asks with the Team copy; Keep a copy leaves through the leave flow with a copy', async () => {
    const { ctx, ids } = await setup();
    await fireEvent.press(screen.getByLabelText('Leave Op Shared'));
    expect(screen.getByText('Leave Op Shared?')).toBeTruthy();
    expect(screen.getByText("You won't see your team's changes any more.")).toBeTruthy();
    await fireEvent.press(screen.getByRole('button', { name: 'Keep a copy' }));
    await waitFor(() => expect(sharingApi.leaveMission).toHaveBeenCalledWith(ids['Op Shared'], expect.any(String), true));
    // The copy (keeping the name) is the user's own; the original stays until sync takes it, hidden.
    await waitFor(async () => expect(await ctx.db.getAll('SELECT id FROM missions WHERE name = ? AND created_by = ?', ['Op Shared', ME])).toHaveLength(1));
    await waitFor(() => expect(screen.queryByText('Leave Op Shared?')).toBeNull());
  });

  it('Leave without a copy leaves with none, and the mission goes from the list', async () => {
    const { ctx, ids } = await setup();
    await fireEvent.press(screen.getByLabelText('Leave Op Shared'));
    await fireEvent.press(screen.getByRole('button', { name: 'Leave without a copy' }));
    await waitFor(() => expect(sharingApi.leaveMission).toHaveBeenCalledWith(ids['Op Shared'], expect.any(String), false));
    await waitFor(() => expect(screen.queryByLabelText('Open Op Shared')).toBeNull());
    expect(await ctx.db.getAll('SELECT id FROM missions WHERE name = ? AND created_by = ?', ['Op Shared', ME])).toHaveLength(0);
  });

  it('Leave offline keeps the dialog with what to do, and makes no copy', async () => {
    jest.mocked(sharingApi.reachServer).mockResolvedValueOnce({ ok: false, error: { code: 'offline', message: 'No connection. Try again.' } });
    const { ctx } = await setup();
    await fireEvent.press(screen.getByLabelText('Leave Op Shared'));
    await fireEvent.press(screen.getByRole('button', { name: 'Keep a copy' }));
    expect(await screen.findByText("Couldn't reach the server, so leaving Op Shared was unsuccessful. Make sure you're online, then try again.")).toBeTruthy();
    expect(sharingApi.leaveMission).not.toHaveBeenCalled();
    expect(await ctx.db.getAll('SELECT id FROM missions WHERE name = ?', ['Op Shared'])).toHaveLength(1);
  });

  it('a Leave that throws says so, and Leave can be tapped again', async () => {
    jest.mocked(sharingApi.reachServer).mockRejectedValueOnce(new Error('boom'));
    await setup();
    await fireEvent.press(screen.getByLabelText('Leave Op Shared'));
    await fireEvent.press(screen.getByRole('button', { name: 'Keep a copy' }));
    expect(
      await screen.findByText("Something went wrong while leaving Op Shared, so it may not have finished. If Op Shared is still on your Missions list, tap Leave again."),
    ).toBeTruthy();
    await fireEvent.press(screen.getByRole('button', { name: 'Keep a copy' }));
    await waitFor(() => expect(sharingApi.leaveMission).toHaveBeenCalledTimes(1));
  });

  it('Leave answered not_found: the dialog closes and a toast says so; no second copy', async () => {
    jest.mocked(sharingApi.leaveMission).mockResolvedValueOnce({ ok: false, error: { code: 'not_found', message: 'Not found.' } });
    const { ctx } = await setup();
    await fireEvent.press(screen.getByLabelText('Leave Op Shared'));
    await fireEvent.press(screen.getByRole('button', { name: 'Keep a copy' }));
    await waitFor(() => expect(screen.queryByText('Leave Op Shared?')).toBeNull());
    expect(useToast.getState().toast).toMatchObject({
      message: "You're no longer in Op Shared, so there was nothing to leave: an earlier Leave may have gone through, or you left or were removed on another phone. Your copy is kept on this phone. Op Shared is off your Missions list now; there's nothing else to do.",
    });
    expect(await ctx.db.getAll('SELECT id FROM missions WHERE name = ? AND created_by = ?', ['Op Shared', ME])).toHaveLength(1);
  });

  it('a refused Leave keeps the dialog with the reason; the copy is kept', async () => {
    jest.mocked(sharingApi.leaveMission).mockResolvedValueOnce({ ok: false, error: { code: 'callsign_required', message: 'server text' } });
    const { ctx } = await setup();
    await fireEvent.press(screen.getByLabelText('Leave Op Shared'));
    await fireEvent.press(screen.getByRole('button', { name: 'Keep a copy' }));
    expect(
      await screen.findByText(
        `Leaving Op Shared didn't work, so you're still in the shared mission. Your copy is kept on this phone. ${CALLSIGN_REQUIRED}, then tap Leave again.`,
      ),
    ).toBeTruthy();
    expect(await ctx.db.getAll('SELECT id FROM missions WHERE name = ?', ['Op Shared'])).toHaveLength(2);
  });
});

/** This account's subscription: running (ends tomorrow) or ended yesterday. */
/** Whether the shared missions run, as synced (a member's is view only while it doesn't). */
function missionsRun(running: boolean) {
  mockRunning.value = running;
}
const card = (name: string) => screen.getByLabelText(`Open ${name}`);

describe('MissionsScreen: a shared mission that is not running', () => {
  it("a member's mission that isn't running: its tag says so (undimmed), and a tap asks instead of opening the map", async () => {
    missionsRun(false);
    await setup();
    expect(await within(card('Op Shared')).findByText('Ended')).toBeTruthy();
    expect(within(card('Op Shared')).getByTestId('mission-card-thumb').props.className).toBeUndefined();
    await fireEvent.press(card('Op Shared'));
    expect(await screen.findByText(lockedTitle('Op Shared'))).toBeTruthy();
    expect(screen.getByText(LOCKED_MESSAGE)).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Open' })).toBeTruthy();
    expect(mockRouter.push).not.toHaveBeenCalled();
    // It can still be left.
    expect(screen.getByLabelText('Leave Op Shared')).toBeTruthy();
  });

  it('its own and phone-only missions stay open', async () => {
    missionsRun(false);
    await setup();
    await within(card('Op Shared')).findByText('Ended');
    await fireEvent.press(card('Op Mine'));
    expect(mockRouter.push).toHaveBeenCalledWith(expect.objectContaining({ pathname: '/missions/[missionId]' }));
    expect(useLockedMission.getState().missionId).toBeNull();
  });

  it('a member of a running mission opens it as before', async () => {
    missionsRun(true);
    const { ids } = await setup();
    await within(card('Op Shared')).findByText('Running');
    await fireEvent.press(card('Op Shared'));
    expect(mockRouter.push).toHaveBeenCalledWith({ pathname: '/missions/[missionId]', params: { missionId: ids['Op Shared'] } });
  });

  it('Make a copy copies it as its own mission and opens the copy', async () => {
    missionsRun(false);
    const { ids } = await setup();
    await within(card('Op Shared')).findByText('Ended');
    await fireEvent.press(card('Op Shared'));
    await fireEvent.press(await screen.findByRole('button', { name: 'Make a copy' }));
    await waitFor(() => expect(mockRouter.push).toHaveBeenCalledTimes(1));
    const opened = mockRouter.push.mock.calls[0][0] as { pathname: string; params: { missionId: string } };
    expect(opened.pathname).toBe('/missions/[missionId]');
    expect(opened.params.missionId).not.toBe(ids['Op Shared']);
    expect(await screen.findByLabelText('Open Op Shared (copy)')).toBeTruthy();
    expect(screen.queryByText(lockedTitle('Op Shared'))).toBeNull();
  });

  it('Cancel closes the popup', async () => {
    missionsRun(false);
    await setup();
    await within(card('Op Shared')).findByText('Ended');
    await fireEvent.press(card('Op Shared'));
    await fireEvent.press(await screen.findByRole('button', { name: 'Cancel' }));
    await waitFor(() => expect(screen.queryByText(lockedTitle('Op Shared'))).toBeNull());
    expect(useLockedMission.getState().missionId).toBeNull();
  });

  it('started by its host while Missions stays on screen: the card says Running as soon as sync brings it, and opens', async () => {
    missionsRun(false);
    const { ctx, ids } = await setup();
    await within(card('Op Shared')).findByText('Ended');
    await act(async () => setRun(ctx.db, ids['Op Shared'], 'running'));
    expect(await within(card('Op Shared')).findByText('Running')).toBeTruthy();
    await fireEvent.press(card('Op Shared'));
    expect(mockRouter.push).toHaveBeenCalledWith({ pathname: '/missions/[missionId]', params: { missionId: ids['Op Shared'] } });
  });

  it('a stopped one shows STOPPED in red', async () => {
    missionsRun(true);
    const { ctx, ids } = await setup();
    await act(async () => setRun(ctx.db, ids['Op Shared'], 'stopped'));
    const tag = await within(card('Op Shared')).findByText('Stopped');
    expect(tag.props.className).toContain('text-danger');
  });

  it('a mission only on this phone has no run tag', async () => {
    missionsRun(true);
    await setup();
    await within(card('Op Shared')).findByText('Running');
    expect(within(card('Op Local')).queryByTestId('mission-card-run')).toBeNull();
  });

  it('Open opens it to look at, view only', async () => {
    missionsRun(false);
    const { ids } = await setup();
    await within(card('Op Shared')).findByText('Ended');
    await fireEvent.press(card('Op Shared'));
    await fireEvent.press(await screen.findByRole('button', { name: 'Open' }));
    expect(mockRouter.push).toHaveBeenCalledWith({ pathname: '/missions/[missionId]', params: { missionId: ids['Op Shared'] } });
    expect(useLockedMission.getState().missionId).toBeNull();
  });
});

const listedNames = () => screen.queryAllByLabelText(/^Open /).map((n) => (n.props.accessibilityLabel as string).slice('Open '.length));

describe('MissionsScreen: grouped by kind, with All, Hosting, Joined and Local filters', () => {
  beforeEach(() => missionsRun(true));

  it('groups the missions: Hosting (yours on the server, shared with anyone or not yet), Joined (someone else\'s, or being left), On this device', async () => {
    await setup();
    expect(screen.getByLabelText('All, 5 missions')).toBeTruthy();
    expect(screen.getByLabelText('Hosting, 2 missions')).toBeTruthy();
    expect(screen.getByLabelText('Joined, 2 missions')).toBeTruthy();
    expect(screen.getByLabelText('Local, 1 mission')).toBeTruthy();
    expect(screen.getByLabelText('All, 5 missions').props.accessibilityState).toMatchObject({ selected: true });
    const groups = within(screen.getByTestId('missions-scroll'));
    expect(groups.getByText('HOSTING  ·  2')).toBeTruthy();
    expect(groups.getByText('JOINED  ·  2')).toBeTruthy();
    expect(groups.getByText('ON THIS DEVICE  ·  1')).toBeTruthy();
    // In that order, each group's missions under its heading.
    const names = listedNames();
    expect(names.indexOf('Op Local')).toBe(4);
    expect(names.slice(0, 2).sort()).toEqual(['Op Mine', 'Op Solo']);
    expect(names.slice(2, 4).sort()).toEqual(['Op Gone', 'Op Shared']);
  });

  it('a filter lists only its group, and the choice is kept', async () => {
    await setup();
    await fireEvent.press(screen.getByLabelText('Joined, 2 missions'));
    await waitFor(() => expect(listedNames().sort()).toEqual(['Op Gone', 'Op Shared']));
    expect(useSettings.getState().missionFilter).toBe('joined');
    expect(screen.queryByText(/^HOSTING/)).toBeNull();
    await fireEvent.press(screen.getByLabelText('Local, 1 mission'));
    await waitFor(() => expect(listedNames()).toEqual(['Op Local']));
    expect(useSettings.getState().missionFilter).toBe('local');
    await fireEvent.press(screen.getByLabelText('All, 5 missions'));
    await waitFor(() => expect(listedNames()).toHaveLength(5));
  });

  it('a search looks only within the chosen filter, which stays on screen', async () => {
    await setup();
    await fireEvent.press(screen.getByLabelText('Hosting, 2 missions'));
    await fireEvent.press(screen.getByLabelText('Search missions'));
    await fireEvent.changeText(screen.getByLabelText('Search by name'), 'Op');
    await waitFor(() => expect(listedNames().sort()).toEqual(['Op Mine', 'Op Solo']));
    expect(screen.getByLabelText('Hosting, 2 missions')).toBeTruthy();
  });

  it('an empty group\'s filter: its heading at 0, what to do to get one, and no swipe hint; All lists the rest', async () => {
    useSettings.setState({ missionFilter: 'joined' });
    const ctx = makeTestContext({ synced: true });
    for (const name of ['Op One', 'Op Two']) await createMission(ctx, { name });
    await renderWithProviders(<MissionsScreen />, ctx);
    expect(await screen.findByText(noMissionsOfKind('joined'))).toBeTruthy();
    expect(screen.getByText('JOINED  ·  0')).toBeTruthy();
    expect(screen.getByText('Hosted by someone else. You see what they share.')).toBeTruthy();
    expect(listedNames()).toEqual([]);
    expect(screen.queryByText('Tap ⋯ on a mission to share, rename or delete it')).toBeNull();
    await fireEvent.press(screen.getByLabelText('All, 2 missions'));
    await waitFor(() => expect(listedNames().sort()).toEqual(['Op One', 'Op Two']));
    expect(screen.getByText('Tap ⋯ on a mission to share, rename or delete it')).toBeTruthy();
  });
});

it('a filter with nothing in it says so', async () => {
  missionsRun(true);
  const ctx = makeTestContext({ synced: true });
  const r = await createMission(ctx, { name: 'Op Shared' });
  await createMission(ctx, { name: 'Op Local' });
  if (!r.ok) throw new Error('setup');
  await member(ctx.db, r.value.id, OWNER, true);
  await member(ctx.db, r.value.id, ME, false);
  await renderWithProviders(<MissionsScreen />, ctx);
  await fireEvent.press(await screen.findByLabelText('Hosting, 0 missions'));
  expect(await screen.findByText(noMissionsOfKind('hosting'))).toBeTruthy();
});


describe('MissionsScreen: a mission\'s ⋯ and Get started', () => {
  beforeEach(() => {
    missionsRun(true);
    useMissionIntent.setState({ intent: null });
  });

  it('⋯ (or a long press) opens the mission\'s sheet', async () => {
    const { ids } = await setup();
    await fireEvent.press(screen.getByRole('button', { name: 'More for Op Local' }));
    expect(mockRouter.push).toHaveBeenCalledWith({ pathname: '/missions/actions/[missionId]', params: { missionId: ids['Op Local'] } });
    await fireEvent(card('Op Mine'), 'longPress');
    expect(mockRouter.push).toHaveBeenCalledWith({ pathname: '/missions/actions/[missionId]', params: { missionId: ids['Op Mine'] } });
  });

  it('what the sheet asks is done here, with Missions\' own confirms: Delete, Leave, Stop sharing', async () => {
    const { ids } = await setup();
    await act(async () => useMissionIntent.getState().ask(ids['Op Local'], 'delete'));
    expect(await screen.findByText('Delete mission?')).toBeTruthy();
    await fireEvent.press(screen.getByRole('button', { name: 'Cancel' }));
    await act(async () => useMissionIntent.getState().ask(ids['Op Mine'], 'stop'));
    expect(await screen.findByText(END_CONFIRM.title)).toBeTruthy();
    await fireEvent.press(screen.getByRole('button', { name: END_CONFIRM.confirm }));
    await waitFor(() => expect(sharingApi.endMissionOnServer).toHaveBeenCalledWith(ids['Op Mine']));
    expect(useMissionIntent.getState().intent).toBeNull();
  });

  it('Start sharing with nothing to share it with opens Plans for that mission', async () => {
    const { ids } = await setup();
    await act(async () => useMissionIntent.getState().ask(ids['Op Local'], 'start'));
    await waitFor(() => expect(mockRouter.push).toHaveBeenCalledWith({ pathname: '/plans', params: { start: ids['Op Local'] } }));
  });

  it('Get started: a first mission of your own ticks step 1 and offers Start sharing it; closing it is remembered', async () => {
    const ctx = makeTestContext({ synced: true });
    const r = await createMission(ctx, { name: 'Op One' });
    if (!r.ok) throw new Error('setup');
    await renderWithProviders(<MissionsScreen />, ctx);
    const card = await screen.findByTestId('get-started');
    expect(within(card).getByText('GET STARTED  ·  1 OF 3')).toBeTruthy();
    await fireEvent.press(within(card).getByRole('button', { name: 'Start sharing Op One' }));
    expect(mockRouter.push).toHaveBeenCalledWith({ pathname: '/plans', params: { start: r.value.id } });
    await fireEvent.press(within(card).getByRole('button', { name: 'Close Get started' }));
    await waitFor(() => expect(screen.queryByTestId('get-started')).toBeNull());
    expect(useSettings.getState().getStartedDismissed).toBe(true);
  });

  it('Get started goes once a mission of yours is shared with someone', async () => {
    await setup();
    expect(screen.queryByTestId('get-started')).toBeNull();
  });
});
