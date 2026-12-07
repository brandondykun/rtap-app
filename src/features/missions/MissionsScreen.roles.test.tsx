import { act, fireEvent, screen, waitFor, within } from '@testing-library/react-native';

import { LOCKED_MESSAGE, lockedTitle } from '@/features/sharing/messages';
import { HOSTING_EMPTY, JOINED_EMPTY } from '@/features/onboarding/steps';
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
  await waitFor(() => expect(within(screen.getByLabelText('Open Op Shared')).queryByTestId('mission-card-members')).not.toBeNull());
  return { ctx, ids };
}

describe('MissionsScreen: what each role may do to a mission', () => {
  it("no card swipes: what each may do is in its ⋯ sheet (More, or a long press)", async () => {
    await setup();
    for (const name of ['Op Shared', 'Op Mine', 'Op Local', 'Op Gone']) {
      for (const label of ['Edit', 'Delete', 'Leave']) expect(screen.queryByLabelText(`${label} ${name}`)).toBeNull();
      expect(screen.getByLabelText(`Open ${name}`).props.accessibilityActions).toEqual([{ name: 'more', label: 'More' }]);
    }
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
    await within(card('Op Shared')).findByText('Live');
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

  it('started by its host while Missions stays on screen: the card says Live as soon as sync brings it, and opens', async () => {
    missionsRun(false);
    const { ctx, ids } = await setup();
    await within(card('Op Shared')).findByText('Ended');
    await act(async () => setRun(ctx.db, ids['Op Shared'], 'running'));
    expect(await within(card('Op Shared')).findByText('Live')).toBeTruthy();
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

  it('loading: a stopped shared mission shows Stopped, in its group, from the first frame it appears (never Live first)', async () => {
    const ctx = makeTestContext({ synced: true });
    const r = await createMission(ctx, { name: 'Op Shared' });
    if (!r.ok) throw new Error('setup');
    await member(ctx.db, r.value.id, OWNER, true);
    await member(ctx.db, r.value.id, ME, false);
    await setRun(ctx.db, r.value.id, 'stopped');
    await renderWithProviders(<MissionsScreen />, ctx);
    // The moment the card is there, everything on it is already right: no waiting for a second query to answer.
    const shown = await screen.findByLabelText('Open Op Shared');
    expect(within(shown).getByText('Stopped')).toBeTruthy();
    expect(within(shown).queryByText('Live')).toBeNull();
    expect(within(shown).getByTestId('mission-card-members')).toBeTruthy();
  });

  it('a mission only on this device has no run tag', async () => {
    missionsRun(true);
    await setup();
    await within(card('Op Shared')).findByText('Live');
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

describe('MissionsScreen: grouped by kind, with All, Hosting, Joined and Personal filters', () => {
  beforeEach(() => missionsRun(true));

  it('groups the missions: Hosting (yours on the server, shared with anyone or not yet), Joined (someone else\'s, or being left), Personal', async () => {
    await setup();
    expect(screen.getByLabelText('All, 5 missions')).toBeTruthy();
    expect(screen.getByLabelText('Hosting, 2 missions')).toBeTruthy();
    expect(screen.getByLabelText('Joined, 2 missions')).toBeTruthy();
    expect(screen.getByLabelText('Personal, 1 mission')).toBeTruthy();
    expect(screen.getByLabelText('All, 5 missions').props.accessibilityState).toMatchObject({ selected: true });
    const groups = within(screen.getByTestId('missions-scroll'));
    expect(groups.getByText('HOSTING  ·  2')).toBeTruthy();
    expect(groups.getByText('JOINED  ·  2')).toBeTruthy();
    expect(groups.getByText('PERSONAL  ·  1')).toBeTruthy();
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
    await fireEvent.press(screen.getByLabelText('Personal, 1 mission'));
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

  it('an empty group\'s filter: its heading at 0 and what to do to get one; All lists the rest', async () => {
    useSettings.setState({ missionFilter: 'joined' });
    const ctx = makeTestContext({ synced: true });
    for (const name of ['Op One', 'Op Two']) await createMission(ctx, { name });
    await renderWithProviders(<MissionsScreen />, ctx);
    expect(await screen.findByTestId('missions-empty-joined')).toBeTruthy();
    expect(screen.getByText('JOINED  ·  0')).toBeTruthy();
    expect(screen.getByText('Hosted by someone else. You see what they share.')).toBeTruthy();
    expect(listedNames()).toEqual([]);
    await fireEvent.press(screen.getByLabelText('All, 2 missions'));
    await waitFor(() => expect(listedNames().sort()).toEqual(['Op One', 'Op Two']));
  });
});

it('a filter with nothing in it shows how to fill it', async () => {
  missionsRun(true);
  const ctx = makeTestContext({ synced: true });
  const r = await createMission(ctx, { name: 'Op Shared' });
  await createMission(ctx, { name: 'Op Local' });
  if (!r.ok) throw new Error('setup');
  await member(ctx.db, r.value.id, OWNER, true);
  await member(ctx.db, r.value.id, ME, false);
  await renderWithProviders(<MissionsScreen />, ctx);
  await fireEvent.press(await screen.findByLabelText('Hosting, 0 missions'));
  expect(await screen.findByTestId('missions-empty-hosting')).toBeTruthy();
});


describe('MissionsScreen: a mission\'s ⋯, and empty Hosting and Joined', () => {
  beforeEach(() => {
    missionsRun(true);
    useMissionIntent.setState({ intent: null });
  });

  it('⋯ (or a long press) opens the mission\'s sheet', async () => {
    const { ids } = await setup();
    await fireEvent.press(screen.getByRole('button', { name: 'More for Op Local' }));
    expect(mockRouter.push).toHaveBeenCalledWith({ pathname: '/missions/actions/[missionId]', params: { missionId: ids['Op Local'], name: 'Op Local' } });
    await fireEvent(card('Op Mine'), 'longPress');
    expect(mockRouter.push).toHaveBeenCalledWith({ pathname: '/missions/actions/[missionId]', params: { missionId: ids['Op Mine'], name: 'Op Mine' } });
  });

  it('Start sharing with nothing to share it with opens the sheet saying a subscription or Op Pass is needed', async () => {
    const { ids } = await setup();
    await act(async () => useMissionIntent.getState().ask(ids['Op Local'], 'start'));
    await waitFor(() => expect(mockRouter.push).toHaveBeenCalledWith({ pathname: '/team/plan-needed/[missionId]', params: { missionId: ids['Op Local'], name: 'Op Local' } }));
  });

  const hostingCard = () => within(screen.getByTestId('missions-empty-hosting'));

  it('All, nothing hosted or joined: the groups with missions first, then an empty Hosting and Joined, each with its dashed card', async () => {
    useAccount.setState({ user: null });
    const ctx = makeTestContext({ synced: true });
    await createMission(ctx, { name: 'Op One' });
    await renderWithProviders(<MissionsScreen />, ctx);
    await screen.findByTestId('missions-empty-hosting');
    const headings = screen.getAllByRole('header').map((h) => h.props.accessibilityLabel).filter((l) => /missions?$/.test(l ?? ''));
    expect(headings).toEqual(['Personal: 1 mission', 'Hosting: 0 missions', 'Joined: 0 missions']);
    expect(screen.getByTestId('missions-empty-joined')).toBeTruthy();
    // No + Join on the heading while the card says it.
    expect(screen.queryByRole('button', { name: JOINED_EMPTY.action })).toBeNull();
  });

  it('empty Hosting, signed out: Sign in', async () => {
    useAccount.setState({ user: null });
    const ctx = makeTestContext({ synced: true });
    await createMission(ctx, { name: 'Op One' });
    await renderWithProviders(<MissionsScreen />, ctx);
    await screen.findByTestId('missions-empty-hosting');
    expect(hostingCard().getByText(HOSTING_EMPTY.signIn.text)).toBeTruthy();
    await fireEvent.press(screen.getByTestId('missions-empty-hosting'));
    expect(mockRouter.push).toHaveBeenCalledWith({ pathname: '/account/sign-in', params: { from: 'menu' } });
  });

  it('empty Hosting, signed in with nothing to share with: See plans, for the latest mission on this device (it starts once bought)', async () => {
    const ctx = makeTestContext({ synced: true });
    const r = await createMission(ctx, { name: 'Op One' });
    if (!r.ok) throw new Error('setup');
    await renderWithProviders(<MissionsScreen />, ctx);
    await screen.findByTestId('missions-empty-hosting');
    expect(hostingCard().getByText(HOSTING_EMPTY.plan.text)).toBeTruthy();
    await fireEvent.press(screen.getByTestId('missions-empty-hosting'));
    expect(mockRouter.push).toHaveBeenCalledWith({ pathname: '/plans', params: { start: r.value.id } });
  });

  it('empty Hosting, able to share (an unused Op Pass): Start sharing the latest mission on this device', async () => {
    const user = useAccount.getState().user as User;
    useAccount.setState({ user: { ...user, op_passes: [{ mission: null, expires_at: null }] } as unknown as User });
    const ctx = makeTestContext({ synced: true });
    await createMission(ctx, { name: 'Op One' });
    await renderWithProviders(<MissionsScreen />, ctx);
    await screen.findByTestId('missions-empty-hosting');
    expect(hostingCard().getByText(HOSTING_EMPTY.start.text('Op One'))).toBeTruthy();
    expect(hostingCard().getByText(HOSTING_EMPTY.start.action)).toBeTruthy();
  });

  it('empty Hosting, able to share but no mission of your own: Create', async () => {
    const user = useAccount.getState().user as User;
    useAccount.setState({ user: { ...user, op_passes: [{ mission: null, expires_at: null }] } as unknown as User });
    useSettings.setState({ missionFilter: 'hosting' });
    // Only a mission someone else hosts.
    const ctx = makeTestContext({ synced: true });
    const r = await createMission(ctx, { name: 'Op Theirs' });
    if (!r.ok) throw new Error('setup');
    await member(ctx.db, r.value.id, OWNER, true);
    await member(ctx.db, r.value.id, ME, false);
    await renderWithProviders(<MissionsScreen />, ctx);
    await screen.findByTestId('missions-empty-hosting');
    expect(hostingCard().getByText(HOSTING_EMPTY.create.text)).toBeTruthy();
    await fireEvent.press(screen.getByTestId('missions-empty-hosting'));
    expect(mockRouter.push).toHaveBeenCalledWith({ pathname: '/missions/new', params: { stay: '1' } });
  });

  it('with missions joined and hosted: no dashed cards, and + Join on the Joined heading', async () => {
    await setup();
    expect(screen.queryByTestId('missions-empty-hosting')).toBeNull();
    expect(screen.queryByTestId('missions-empty-joined')).toBeNull();
    expect(screen.getByRole('button', { name: JOINED_EMPTY.action })).toBeTruthy();
  });
});

describe('MissionsScreen: Personal, each card SYNCED or ON DEVICE', () => {
  beforeEach(() => missionsRun(true));

  /** As the server sends it: 1 for a mission kept on the server but never started, 0 once started. */
  const syncOnly = (db: AppDb, missionId: string, value: 0 | 1) => db.execute('UPDATE missions SET sync_only = ? WHERE id = ?', [value, missionId]);
  const place = (name: string) => within(card(name)).queryByTestId('mission-card-place');

  /** Op Synced (yours on the server, never started), Op Device (only here) and Op Started (yours, started). */
  async function personalSetup(render = true) {
    const ctx = makeTestContext({ synced: true });
    const ids: Record<string, string> = {};
    for (const name of ['Op Synced', 'Op Device', 'Op Started']) {
      const r = await createMission(ctx, { name });
      if (!r.ok) throw new Error('setup');
      ids[name] = r.value.id;
    }
    await member(ctx.db, ids['Op Synced'], ME, true);
    await syncOnly(ctx.db, ids['Op Synced'], 1);
    await member(ctx.db, ids['Op Started'], ME, true);
    await syncOnly(ctx.db, ids['Op Started'], 0);
    await setRun(ctx.db, ids['Op Started'], 'ended');
    if (render) {
      await renderWithProviders(<MissionsScreen />, ctx);
      await screen.findByLabelText('Open Op Synced');
    }
    return { ctx, ids };
  }

  it('a synced personal mission sits in Personal with SYNCED', async () => {
    await personalSetup();
    expect(screen.getByLabelText('Personal, 2 missions')).toBeTruthy();
    expect(screen.getByText('PERSONAL  ·  2')).toBeTruthy();
    expect(within(place('Op Synced')!).getByText('Synced')).toBeTruthy();
    // Personal: no members line and no run tag.
    expect(within(card('Op Synced')).queryByTestId('mission-card-members')).toBeNull();
    expect(within(card('Op Synced')).queryByTestId('mission-card-run')).toBeNull();
    expect(listedNames().indexOf('Op Synced')).toBeGreaterThan(listedNames().indexOf('Op Started'));
  });

  it('a device-only one shows ON DEVICE', async () => {
    await personalSetup();
    expect(within(place('Op Device')!).getByText('On device')).toBeTruthy();
    expect(card('Op Device').props.accessibilityHint).toMatch(/On device/);
    expect(card('Op Synced').props.accessibilityHint).toMatch(/Synced/);
  });

  it('once started it is in Hosting', async () => {
    await personalSetup();
    expect(screen.getByLabelText('Hosting, 1 mission')).toBeTruthy();
    expect(place('Op Started')).toBeNull();
    expect(within(card('Op Started')).getByTestId('mission-card-run')).toBeTruthy();
    expect(listedNames()[0]).toBe('Op Started');
  });

  it("taken off the server (the owner's row departing): a synced one stays in Personal with SYNCED, a hosted one in Hosting, never under Joined", async () => {
    const { ctx, ids } = await personalSetup(false);
    await member(ctx.db, ids['Op Synced'], ME, true, 'departing');
    await member(ctx.db, ids['Op Started'], ME, true, 'departing');
    await renderWithProviders(<MissionsScreen />, ctx);
    await screen.findByLabelText('Open Op Synced');
    expect(screen.getByLabelText('Personal, 2 missions')).toBeTruthy();
    expect(screen.getByLabelText('Hosting, 1 mission')).toBeTruthy();
    expect(screen.queryByLabelText(/^Joined, [1-9]/)).toBeNull();
    expect(within(place('Op Synced')!).getByText('Synced')).toBeTruthy();
    // No host line naming the user: theirs, so You host.
    const members = within(card('Op Started')).getByTestId('mission-card-members');
    expect(within(members).getByText(/You host/)).toBeTruthy();
    expect(within(members).queryByText(/^Host /)).toBeNull();
  });

  it('never a flash: no tag before the role is read', async () => {
    const roles = jest.requireActual('@/features/sharing/roles') as typeof import('@/features/sharing/roles');
    const { Subject } = jest.requireActual('rxjs') as typeof import('rxjs');
    const answer = new Subject<ReadonlyMap<string, import('@/features/sharing/roles').MissionShare>>();
    const spy = jest.spyOn(roles, 'observeMySharedMissions').mockReturnValue(answer);
    try {
      const { ctx, ids } = await personalSetup(false);
      await renderWithProviders(<MissionsScreen />, ctx);
      await screen.findByTestId('missions-loading');
      expect(screen.queryByLabelText('Open Op Synced')).toBeNull();
      expect(screen.queryByTestId('mission-card-place')).toBeNull();
      await act(async () => answer.next(new Map([[ids['Op Synced'], { role: 'owner', members: 1, host: ME, syncOnly: true }]])));
      // The first frame with the card already has its right tag.
      await screen.findByLabelText('Open Op Synced');
      expect(within(place('Op Synced')!).getByText('Synced')).toBeTruthy();
    } finally {
      spy.mockRestore();
    }
  });
});
