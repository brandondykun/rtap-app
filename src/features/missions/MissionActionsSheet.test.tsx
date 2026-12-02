import { fireEvent, screen, waitFor } from '@testing-library/react-native';
import * as Clipboard from 'expo-clipboard';
import { Share } from 'react-native';

import * as sharingApi from '@/features/sharing/api';
import { CALLSIGN_REQUIRED } from '@/features/sharing/api';
import { useToast } from '@/stores/toast';
import { formatDateTime } from '@/features/account/subscription';
import { END_CONFIRM, KEEP_A_COPY, LEAVE_WITHOUT_COPY, SIGN_IN_TO_SHARE, SIGN_IN_TO_SYNC } from '@/features/sharing/messages';
import { syncToCloud } from '@/features/sharing/sync-to-cloud';
import { useMissionIntent } from '@/features/sharing/mission-intent';
import { setRun } from '@/features/sharing/team-fixtures';
import type { AppDb } from '@/lib/db/app-db';
import { makeTestContext } from '@/lib/db/test-database';
import type { components } from '@/lib/api/schema';
import { useAccount } from '@/stores/account';
import { renderWithProviders } from '@/test-utils/render';

import { createMission } from './commands';
import { findMission } from './repository';
import { MissionActionsSheet } from './MissionActionsSheet';

const mockRouter = { back: jest.fn(), push: jest.fn() };
const mockNavigation = { setOptions: jest.fn() };
jest.mock('expo-router', () => ({ useRouter: () => mockRouter, useNavigation: () => mockNavigation }));
jest.mock('@/features/sharing/api', () => ({
  ...jest.requireActual('@/features/sharing/api'),
  leaveMission: jest.fn(async () => ({ ok: true, value: undefined })),
  reachServer: jest.fn(async () => ({ ok: true, value: undefined })),
  keepOnDevice: jest.fn(async () => ({ ok: true, value: null })),
  myDepartures: jest.fn(async () => ({ ok: true, value: [] })),
  ackDeparture: jest.fn(async () => ({ ok: true, value: undefined })),
  endMissionOnServer: jest.fn(async () => ({
    ok: true,
    value: { state: 'ended', running: false, started_at: null, ended_at: null, runs_until: null, players: 2, seats: 9, op_pass_expires_at: null, op_pass_plan: null, op_pass_ends_sharing: false },
  })),
}));
jest.mock('@/features/sharing/sync-to-cloud', () => ({ syncToCloud: jest.fn(async () => ({ ok: true, value: null })) }));
const mockDims = { width: 390, height: 844, scale: 3, fontScale: 1 };
jest.mock('react-native/Libraries/Utilities/useWindowDimensions', () => ({ __esModule: true, default: () => mockDims }));

const ME = 'MEME-2345';
let mockCtx: ReturnType<typeof makeTestContext> | null = null;
const OWNER = 'RAVN-2345';
const SUBSCRIBED = { plan: 'squad', source: 'dev', expires_at: null, seats: 9, period: null };

beforeEach(() => {
  jest.clearAllMocks();
  useToast.setState({ toast: null });
  useMissionIntent.setState({ intent: null });
  // The sheet goes, and asks, on the next frames: run them at once.
  jest.spyOn(globalThis, 'requestAnimationFrame').mockImplementation((cb) => {
    cb(0);
    return 0;
  });
  useAccount.setState({ user: { id: 'u', email: 'me@test', email_confirmed: true, public_id: ME, date_joined: '2026-01-01T00:00:00Z', subscription: SUBSCRIBED, op_passes: [] } as unknown as components['schemas']['User'] });
});

async function member(db: AppDb, missionId: string, publicId: string, isOwner: boolean) {
  const data = { mission_id: missionId, public_id: publicId, callsign: publicId, is_owner: isOwner ? 1 : 0, state: 'active', departure_reason: '', joined_at: '2026-11-20T00:00:00Z' };
  await db.execute('INSERT OR REPLACE INTO ps_data__synced_mission_members (id, data) VALUES (?, ?)', [`${missionId}-${publicId}`, JSON.stringify(data)]);
}

/** `synced`: the user's own mission, only synced to their devices (never shared); `uncoveredSince`: frozen since then. */
async function open(role: 'local' | 'owner' | 'member' | 'synced', run: 'running' | 'ended' = 'ended', joinCode: string | null = null, uncoveredSince: string | null = null) {
  const ctx = makeTestContext({ synced: true });
  mockCtx = ctx;
  const r = await createMission(ctx, { name: 'Op Iron' });
  if (!r.ok) throw new Error('setup');
  if (role !== 'local') {
    await member(ctx.db, r.value.id, role === 'member' ? OWNER : ME, true);
    if (role === 'member') await member(ctx.db, r.value.id, ME, false);
    if (role === 'synced') await ctx.db.execute('UPDATE missions SET sync_only = 1 WHERE id = ?', [r.value.id]);
    else await setRun(ctx.db, r.value.id, run);
    if (uncoveredSince) await ctx.db.execute('UPDATE missions SET uncovered_since = ? WHERE id = ?', [uncoveredSince, r.value.id]);
    if (joinCode) await ctx.db.execute('UPDATE missions SET join_code = ? WHERE id = ?', [joinCode, r.value.id]);
  }
  await renderWithProviders(<MissionActionsSheet missionId={r.value.id} />, ctx);
  // Its rows are there once read: Delete for its host, Leave for a member.
  await screen.findByRole('button', { name: role === 'member' ? 'Leave' : 'Delete' });
  return r.value.id;
}

const rows = () => screen.getAllByRole('button').map((b) => b.props.accessibilityLabel).filter((l) => l !== 'Close');

it("a mission only on this device: Sync to cloud, Rename, Delete and Start sharing, no Team; Start sharing goes back for Missions to do", async () => {
  const id = await open('local');
  expect(screen.getByText('Op Iron')).toBeTruthy();
  expect(rows()).toEqual(['Sync to cloud', 'Rename', 'Delete', 'Start sharing']);
  await fireEvent.press(screen.getByRole('button', { name: 'Start sharing' }));
  expect(useMissionIntent.getState().intent).toMatchObject({ missionId: id, action: 'start' });
  expect(mockRouter.back).toHaveBeenCalled();
  // It slides away as usual: only Team, Rename and the confirms replace it at once.
  expect(mockNavigation.setOptions).not.toHaveBeenCalled();
});

it('a shared mission shows its code to send, K7MQ-4XRT, with Copy and Share, to host and member alike', async () => {
  const copy = jest.spyOn(Clipboard, 'setStringAsync').mockResolvedValue(true);
  const share = jest.spyOn(Share, 'share').mockResolvedValue({ action: 'sharedAction' });
  await open('member', 'running', 'K7MQ4XRT');
  expect(await screen.findByTestId('mission-code-card-code')).toHaveTextContent('K7MQ-4XRT');
  await fireEvent.press(screen.getByRole('button', { name: 'Copy' }));
  expect(copy).toHaveBeenCalledWith('K7MQ-4XRT');
  // The button says Copied itself (no toast: it would only show once the sheet had closed).
  expect(await screen.findByRole('button', { name: 'Copied' })).toBeTruthy();
  expect(useToast.getState().toast).toBeNull();
  await fireEvent.press(screen.getByRole('button', { name: 'Share' }));
  expect(share).toHaveBeenCalledWith({ message: 'Join "Op Iron" in RTAP: on Missions, tap Join a mission, then Enter code, and type K7MQ-4XRT.' });
  copy.mockRestore();
  share.mockRestore();
});

it('the host sees it too', async () => {
  await open('owner', 'ended', 'K7MQ4XRT');
  expect(await screen.findByTestId('mission-code-card')).toBeTruthy();
});

it('a mission only on this device has no code', async () => {
  await open('local');
  expect(screen.queryByTestId('mission-code-card')).toBeNull();
});

it('Delete asks in the sheet, then deletes and the sheet goes', async () => {
  const id = await open('local');
  await fireEvent.press(screen.getByRole('button', { name: 'Delete' }));
  expect(screen.getByText('Delete mission?')).toBeTruthy();
  expect(screen.getByText(/Delete Op Iron and its .*This can't be undone\./)).toBeTruthy();
  expect(mockRouter.back).not.toHaveBeenCalled();
  await fireEvent.press(screen.getByRole('button', { name: 'Delete' }));
  await waitFor(() => expect(mockRouter.back).toHaveBeenCalled());
  const ctx = mockCtx!;
  expect(await findMission(ctx.db, id)).toBeNull();
});

it('the Delete confirm: Cancel and Delete side by side, Cancel first, Delete in the darker red', async () => {
  await open('local');
  await fireEvent.press(screen.getByRole('button', { name: 'Delete' }));
  expect(rows()).toEqual(['Cancel', 'Delete']);
  const del = screen.getByRole('button', { name: 'Delete' });
  expect(del.props.className).toContain('flex-1');
  expect(del.props.className).toContain('bg-danger-strong');
});

it('Cancel goes back to the rows, and nothing is deleted', async () => {
  await open('local');
  await fireEvent.press(screen.getByRole('button', { name: 'Delete' }));
  await fireEvent.press(screen.getByRole('button', { name: 'Cancel' }));
  expect(rows()).toEqual(['Sync to cloud', 'Rename', 'Delete', 'Start sharing']);
  expect(mockRouter.back).not.toHaveBeenCalled();
});

it('its host while sharing: End sharing in place of Start, live for how long, and it asks first', async () => {
  await open('owner', 'running');
  expect(rows()).toEqual(['Team', 'Rename', 'Delete', 'End sharing']);
  // Started an hour ago (setRun): live for that long, and what it means.
  expect(screen.getByTestId('mission-sheet-caption')).toHaveTextContent('Live for 1 h · your team sees updates as they happen');
  await fireEvent.press(screen.getByRole('button', { name: 'End sharing' }));
  expect(screen.getByText(END_CONFIRM.title)).toBeTruthy();
  await fireEvent.press(screen.getByRole('button', { name: END_CONFIRM.confirm }));
  await waitFor(() => expect(sharingApi.endMissionOnServer).toHaveBeenCalled());
  await waitFor(() => expect(mockRouter.back).toHaveBeenCalled());
});

it('the header: its picture, name, run tag and who hosts it with the members', async () => {
  await open('owner', 'running');
  const header = screen.getByTestId('mission-sheet-header');
  expect(header).toHaveTextContent(/Op Iron/);
  expect(screen.getByLabelText('Live')).toBeTruthy();
  expect(screen.getByTestId('mission-sheet-members')).toHaveTextContent('You host · 1');
});

it('a mission only on this device: says so, with Start sharing and what it means; no run tag or code', async () => {
  await open('local');
  expect(screen.getByTestId('mission-sheet-header')).toHaveTextContent(/Only on this device/);
  expect(screen.queryByTestId('mission-card-run')).toBeNull();
  expect(screen.getByTestId('mission-sheet-caption')).toHaveTextContent('Your team sees this map live once you start.');
});

it('its host after it stopped: Start sharing again picks up where it left off', async () => {
  await open('owner', 'ended');
  expect(screen.getByTestId('mission-sheet-caption')).toHaveTextContent('Sharing ended. Start again to pick up where you left off.');
});

it('Delete and Leave are red', async () => {
  await open('local');
  expect(screen.getByText('Delete').props.className).toContain('text-danger');
});

it('landscape: the main button and code on the left, the rows on the right', async () => {
  Object.assign(mockDims, { width: 844, height: 390 });
  try {
    await open('owner', 'running', 'K7MQ4XRT');
    const columns = screen.getByTestId('mission-sheet-columns');
    expect(columns).toBeTruthy();
    expect(screen.getByTestId('mission-sheet-caption')).toHaveTextContent('Live for 1 h');
    expect(screen.getByTestId('mission-sheet-caption')).not.toHaveTextContent(/your team sees updates/);
  } finally {
    Object.assign(mockDims, { width: 390, height: 844 });
  }
});

it('a member has no Start or Stop: Team and Leave only', async () => {
  await open('member', 'running');
  expect(screen.queryByTestId('mission-sheet-share')).toBeNull();
});

it('a member: Team and Leave; Leave asks in the sheet, with or without a copy', async () => {
  await open('member', 'running');
  expect(rows()).toEqual(['Team', 'Leave']);
  await fireEvent.press(screen.getByRole('button', { name: 'Leave' }));
  expect(screen.getByText('Leave Op Iron?')).toBeTruthy();
  expect(screen.getByRole('button', { name: KEEP_A_COPY })).toBeTruthy();
  expect(screen.getByRole('button', { name: LEAVE_WITHOUT_COPY })).toBeTruthy();
});

it('Team opens in place of the sheet', async () => {
  const id = await open('owner');
  await fireEvent.press(screen.getByRole('button', { name: 'Team' }));
  await waitFor(() => expect(mockRouter.push).toHaveBeenCalledWith({ pathname: '/team/[missionId]', params: { missionId: id } }));
  expect(mockRouter.back).toHaveBeenCalled();
});

it('Rename edits the name in the sheet; Cancel goes back to the rows, Save renames and the sheet goes', async () => {
  const id = await open('local');
  await fireEvent.press(screen.getByRole('button', { name: 'Rename' }));
  expect(screen.getByText('Rename mission')).toBeTruthy();
  const field = screen.getByLabelText('Mission name');
  expect(field.props.value).toBe('Op Iron');
  await fireEvent.press(screen.getByRole('button', { name: 'Cancel' }));
  expect(rows()).toEqual(['Sync to cloud', 'Rename', 'Delete', 'Start sharing']);
  await fireEvent.press(screen.getByRole('button', { name: 'Rename' }));
  await fireEvent.changeText(screen.getByLabelText('Mission name'), 'Op Steel');
  await fireEvent.press(screen.getByRole('button', { name: 'Save' }));
  await waitFor(() => expect(mockRouter.back).toHaveBeenCalled());
  expect((await findMission(mockCtx!.db, id))?.name).toBe('Op Steel');
  expect(mockRouter.push).not.toHaveBeenCalled();
});

it('Rename with a blank name says so and stays', async () => {
  await open('local');
  await fireEvent.press(screen.getByRole('button', { name: 'Rename' }));
  await fireEvent.changeText(screen.getByLabelText('Mission name'), '   ');
  await fireEvent.press(screen.getByRole('button', { name: 'Save' }));
  expect(await screen.findByText('Enter a mission name.')).toBeTruthy();
  expect(mockRouter.back).not.toHaveBeenCalled();
});

describe('Leave, from the sheet', () => {
  const leaveWith = async (button: string) => {
    const id = await open('member', 'running');
    await fireEvent.press(screen.getByRole('button', { name: 'Leave' }));
    await fireEvent.press(screen.getByRole('button', { name: button }));
    return id;
  };
  const named = (name: string) => mockCtx!.db.getAll('SELECT id FROM missions WHERE name = ?', [name]);
  const mine = (name: string) => mockCtx!.db.getAll('SELECT id FROM missions WHERE name = ? AND created_by = ?', [name, ME]);

  it('Keep a copy leaves with a copy, then the sheet goes', async () => {
    const id = await leaveWith('Keep a copy');
    await waitFor(() => expect(sharingApi.leaveMission).toHaveBeenCalledWith(id, expect.any(String), true));
    await waitFor(() => expect(mockRouter.back).toHaveBeenCalled());
    expect(await mine('Op Iron')).toHaveLength(1);
  });

  it('Leave without a copy leaves with none', async () => {
    const id = await leaveWith('Leave without a copy');
    await waitFor(() => expect(sharingApi.leaveMission).toHaveBeenCalledWith(id, expect.any(String), false));
    await waitFor(() => expect(mockRouter.back).toHaveBeenCalled());
    expect(await mine('Op Iron')).toHaveLength(0);
  });

  it('offline: says what to do, stays, and makes no copy', async () => {
    jest.mocked(sharingApi.reachServer).mockResolvedValueOnce({ ok: false, error: { code: 'offline', message: 'No connection. Try again.' } });
    await leaveWith('Keep a copy');
    expect(await screen.findByText("Couldn't reach the server, so leaving Op Iron was unsuccessful. Make sure you're online, then try again.")).toBeTruthy();
    expect(sharingApi.leaveMission).not.toHaveBeenCalled();
    expect(mockRouter.back).not.toHaveBeenCalled();
    expect(await named('Op Iron')).toHaveLength(1);
  });

  it('one that throws says so, and can be tapped again', async () => {
    jest.mocked(sharingApi.reachServer).mockRejectedValueOnce(new Error('boom'));
    await leaveWith('Keep a copy');
    expect(
      await screen.findByText('Something went wrong while leaving Op Iron, so it may not have finished. If Op Iron is still on your Missions list, tap Leave again.'),
    ).toBeTruthy();
    await fireEvent.press(screen.getByRole('button', { name: 'Keep a copy' }));
    await waitFor(() => expect(sharingApi.leaveMission).toHaveBeenCalledTimes(1));
  });

  it('answered not_found: the sheet goes and a toast says so', async () => {
    jest.mocked(sharingApi.leaveMission).mockResolvedValueOnce({ ok: false, error: { code: 'not_found', message: 'Not found.' } });
    await leaveWith('Keep a copy');
    await waitFor(() => expect(mockRouter.back).toHaveBeenCalled());
    expect(useToast.getState().toast?.message).toMatch(/^You're no longer in Op Iron, so there was nothing to leave/);
  });

  it('refused: the reason shows and the copy is kept', async () => {
    jest.mocked(sharingApi.leaveMission).mockResolvedValueOnce({ ok: false, error: { code: 'callsign_required', message: 'server text' } });
    await leaveWith('Keep a copy');
    expect(
      await screen.findByText(`Leaving Op Iron didn't work, so you're still in the shared mission. Your copy is kept on this device. ${CALLSIGN_REQUIRED}, then tap Leave again.`),
    ).toBeTruthy();
    expect(mockRouter.back).not.toHaveBeenCalled();
    expect(await named('Op Iron')).toHaveLength(2);
  });
});

it('Start sharing signed out: the sheet says an account is needed, with Sign in or create an account in its place', async () => {
  useAccount.setState({ user: null });
  await open('local');
  await fireEvent.press(screen.getByRole('button', { name: 'Start sharing' }));
  expect(screen.getByText('Sign in to share')).toBeTruthy();
  expect(screen.getByText(SIGN_IN_TO_SHARE.message('Op Iron'))).toBeTruthy();
  expect(useMissionIntent.getState().intent).toBeNull();
  expect(mockRouter.push).not.toHaveBeenCalled();
  await fireEvent.press(screen.getByRole('button', { name: 'Cancel' }));
  expect(rows()).toEqual(['Sync to cloud', 'Rename', 'Delete', 'Start sharing']);
  await fireEvent.press(screen.getByRole('button', { name: 'Start sharing' }));
  await fireEvent.press(screen.getByRole('button', { name: 'Sign in' }));
  await waitFor(() => expect(mockRouter.push).toHaveBeenCalledWith({ pathname: '/account/sign-in', params: { from: 'menu' } }));
  expect(mockRouter.back).toHaveBeenCalled();
});

describe('Sync to cloud (a mission only on this device)', () => {
  it('syncs it, says so, and the sheet goes', async () => {
    const id = await open('local');
    await fireEvent.press(screen.getByRole('button', { name: 'Sync to cloud' }));
    await waitFor(() => expect(mockRouter.back).toHaveBeenCalled());
    expect(syncToCloud).toHaveBeenCalledWith(mockCtx, id);
    expect(useToast.getState().toast?.message).toBe('Op Iron is syncing to your other devices.');
  });

  it('with no subscription known here: asks Sync to cloud (it asks /me again), and opens Plans on no_subscription', async () => {
    useAccount.setState((st) => ({ user: { ...st.user!, subscription: null } }));
    jest.mocked(syncToCloud).mockResolvedValueOnce({ ok: false, error: { code: 'no_subscription', message: '' } });
    const id = await open('local');
    await fireEvent.press(screen.getByRole('button', { name: 'Sync to cloud' }));
    await waitFor(() => expect(mockRouter.push).toHaveBeenCalledWith('/plans'));
    expect(syncToCloud).toHaveBeenCalledWith(mockCtx, id);
  });

  it('a departure copy still uploading under its new ids: the sheet goes, and a toast says it is still uploading', async () => {
    jest.mocked(syncToCloud).mockResolvedValueOnce({ ok: false, error: { code: 'not_uploaded', message: '', data: { missionId: 'renewed' } } });
    await open('local');
    await fireEvent.press(screen.getByRole('button', { name: 'Sync to cloud' }));
    await waitFor(() => expect(mockRouter.back).toHaveBeenCalledTimes(1));
    expect(useToast.getState().toast?.message).toBe("This mission is still uploading. Stay connected: it's on your other devices once it has uploaded.");
  });

  it('refused no_subscription after asking /me again: opens Plans too', async () => {
    jest.mocked(syncToCloud).mockResolvedValueOnce({ ok: false, error: { code: 'no_subscription', message: '' } });
    await open('local');
    await fireEvent.press(screen.getByRole('button', { name: 'Sync to cloud' }));
    await waitFor(() => expect(mockRouter.push).toHaveBeenCalledWith('/plans'));
  });

  it('at the cap: says so in the sheet, and stays', async () => {
    jest.mocked(syncToCloud).mockResolvedValueOnce({ ok: false, error: { code: 'mission_limit', message: '', data: { limit: 2 } } });
    await open('local');
    await fireEvent.press(screen.getByRole('button', { name: 'Sync to cloud' }));
    expect(await screen.findByText('Max missions in the cloud reached. Delete an old mission, then try again.')).toBeTruthy();
    expect(mockRouter.back).not.toHaveBeenCalled();
  });

  it('signed out: the sheet asks to sign in first, in its place', async () => {
    useAccount.setState({ user: null });
    await open('local');
    await fireEvent.press(screen.getByRole('button', { name: 'Sync to cloud' }));
    expect(screen.getByText(SIGN_IN_TO_SYNC.title)).toBeTruthy();
    expect(screen.getByText(SIGN_IN_TO_SYNC.message('Op Iron'))).toBeTruthy();
    expect(syncToCloud).not.toHaveBeenCalled();
    await fireEvent.press(screen.getByRole('button', { name: 'Sign in' }));
    await waitFor(() => expect(mockRouter.push).toHaveBeenCalledWith({ pathname: '/account/sign-in', params: { from: 'menu' } }));
  });
});

describe('a synced personal mission', () => {
  it('Keep on this device only, Rename, Delete and Start sharing; no Team and no code', async () => {
    await open('synced', 'ended', 'K7MQ4XRT');
    expect(rows()).toEqual(['Keep on this device only', 'Rename', 'Delete', 'Start sharing']);
    expect(screen.queryByTestId('mission-code-card')).toBeNull();
    expect(screen.getByTestId('mission-sheet-header')).toHaveTextContent(/Synced to your devices/);
  });

  it('Keep on this device only asks first, then keeps it here and the sheet goes', async () => {
    const id = await open('synced');
    await fireEvent.press(screen.getByRole('button', { name: 'Keep on this device only' }));
    expect(screen.getByText('Keep on this device only?')).toBeTruthy();
    expect(screen.getByText('Op Iron stops syncing. Each of your devices keeps its own copy, and changes on one no longer reach the others.')).toBeTruthy();
    expect(rows()).toEqual(['Cancel', 'Keep on device']);
    expect(screen.getByRole('button', { name: 'Keep on device' }).props.className).toContain('bg-accent');
    await fireEvent.press(screen.getByRole('button', { name: 'Keep on device' }));
    await waitFor(() => expect(mockRouter.back).toHaveBeenCalled());
    expect(sharingApi.keepOnDevice).toHaveBeenCalledWith(id);
  });

  it('Keep on device refused: why, and what to do, in the sheet', async () => {
    jest.mocked(sharingApi.keepOnDevice).mockResolvedValueOnce({ ok: false, error: { code: 'offline', message: '' } });
    await open('synced');
    await fireEvent.press(screen.getByRole('button', { name: 'Keep on this device only' }));
    await fireEvent.press(screen.getByRole('button', { name: 'Keep on device' }));
    expect(await screen.findByText("You're offline, so nothing was sent. Connect to the internet, then tap Keep on device again.")).toBeTruthy();
    expect(mockRouter.back).not.toHaveBeenCalled();
  });

  it('Delete says it goes from all your devices', async () => {
    await open('synced');
    await fireEvent.press(screen.getByRole('button', { name: 'Delete' }));
    expect(screen.getByText(/^Delete Op Iron and its .* from all your devices\? This can't be undone\.$/)).toBeTruthy();
  });

  it('frozen (nothing pays for it): a warning with the day it stops syncing, and See plans', async () => {
    useAccount.setState((st) => ({ user: { ...st.user!, subscription: null } }));
    const since = '2026-11-20T10:00:00Z';
    await open('synced', 'ended', null, since);
    const date = formatDateTime(Date.parse(since) + 30 * 86_400_000);
    expect(screen.getByText(`Nothing pays for syncing it now. It stays synced until ${date}, then each of your devices keeps its own copy.`)).toBeTruthy();
    expect(screen.queryByText(/subscription ended/)).toBeNull();
    await fireEvent.press(screen.getByRole('button', { name: 'See plans' }));
    await waitFor(() => expect(mockRouter.push).toHaveBeenCalledWith('/plans'));
  });

  it('not frozen: no warning', async () => {
    await open('synced');
    expect(screen.queryByTestId('mission-frozen-warning')).toBeNull();
  });

  it('marked frozen while a subscription holds (it pays for it again): no warning', async () => {
    await open('synced', 'ended', null, '2026-11-20T10:00:00Z');
    expect(screen.queryByTestId('mission-frozen-warning')).toBeNull();
  });

  it('Keep on device answered after the sheet was swiped away: navigates nowhere', async () => {
    let finish: (r: { ok: true; value: null }) => void = () => {};
    jest.mocked(sharingApi.keepOnDevice).mockImplementationOnce(() => new Promise((res) => (finish = res)));
    await open('synced');
    await fireEvent.press(screen.getByRole('button', { name: 'Keep on this device only' }));
    await fireEvent.press(screen.getByRole('button', { name: 'Keep on device' }));
    await waitFor(() => expect(sharingApi.keepOnDevice).toHaveBeenCalled());
    await screen.unmount();
    finish({ ok: true, value: null });
    await new Promise((r) => setTimeout(r, 50));
    expect(mockRouter.back).not.toHaveBeenCalled();
  });

  it('Keep on device refused as shared now: names the mission and what to do', async () => {
    jest.mocked(sharingApi.keepOnDevice).mockResolvedValueOnce({ ok: false, error: { code: 'mission_shared', message: 'This mission has been shared. Delete it instead.' } });
    await open('synced');
    await fireEvent.press(screen.getByRole('button', { name: 'Keep on this device only' }));
    await fireEvent.press(screen.getByRole('button', { name: 'Keep on device' }));
    expect(
      await screen.findByText('Op Iron was shared with your team, so it stays in the cloud as a hosted mission. Nothing changed on this device.'),
    ).toBeTruthy();
  });
});

describe('a hosted mission whose cover ran out', () => {
  it('warns that it leaves the cloud for the whole team, with See plans', async () => {
    useAccount.setState((st) => ({ user: { ...st.user!, subscription: null } }));
    const since = '2026-11-20T10:00:00Z';
    await open('owner', 'ended', null, since);
    const date = formatDateTime(Date.parse(since) + 30 * 86_400_000);
    expect(screen.getByText(`Nothing pays for this mission now. It stays in the cloud until ${date}, then each device, yours and your team's, keeps its own copy.`)).toBeTruthy();
    expect(screen.getByRole('button', { name: 'See plans' })).toBeTruthy();
  });
});

describe('a failure never outlives its step', () => {
  it('a failed Delete, then Cancel: no error under the rows', async () => {
    const commands = jest.requireActual<typeof import('./commands')>('./commands');
    const spy = jest.spyOn(commands, 'deleteMission').mockResolvedValueOnce({ ok: false, error: 'failed' } as never);
    await open('local');
    await fireEvent.press(screen.getByRole('button', { name: 'Delete' }));
    await fireEvent.press(screen.getByRole('button', { name: 'Delete' }));
    expect(await screen.findByText('Could not delete the mission. Try again.')).toBeTruthy();
    await fireEvent.press(screen.getByRole('button', { name: 'Cancel' }));
    expect(rows()).toEqual(['Sync to cloud', 'Rename', 'Delete', 'Start sharing']);
    expect(screen.queryByText('Could not delete the mission. Try again.')).toBeNull();
    spy.mockRestore();
  });

  it('a blank Rename, then Cancel: no error under the rows', async () => {
    await open('local');
    await fireEvent.press(screen.getByRole('button', { name: 'Rename' }));
    await fireEvent.changeText(screen.getByLabelText('Mission name'), '   ');
    await fireEvent.press(screen.getByRole('button', { name: 'Save' }));
    expect(await screen.findByText('Enter a mission name.')).toBeTruthy();
    await fireEvent.press(screen.getByRole('button', { name: 'Cancel' }));
    expect(screen.queryByText('Enter a mission name.')).toBeNull();
  });

  it("Sync's failure shows under the rows, and goes when a confirm opens", async () => {
    jest.mocked(syncToCloud).mockResolvedValueOnce({ ok: false, error: { code: 'mission_limit', message: '' } });
    await open('local');
    await fireEvent.press(screen.getByRole('button', { name: 'Sync to cloud' }));
    const line = 'Max missions in the cloud reached. Delete an old mission, then try again.';
    expect(await screen.findByText(line)).toBeTruthy();
    await fireEvent.press(screen.getByRole('button', { name: 'Delete' }));
    expect(screen.queryByText(line)).toBeNull();
    await fireEvent.press(screen.getByRole('button', { name: 'Cancel' }));
    expect(screen.queryByText(line)).toBeNull();
  });
});

describe('Sync to cloud answered after the sheet closed', () => {
  it('navigates nowhere (the toast still says so)', async () => {
    let finish: (r: { ok: true; value: string }) => void = () => {};
    jest.mocked(syncToCloud).mockImplementationOnce(() => new Promise((res) => (finish = res)));
    await open('local');
    await fireEvent.press(screen.getByRole('button', { name: 'Sync to cloud' }));
    await fireEvent.press(screen.getByRole('button', { name: 'Close' }));
    expect(mockRouter.back).toHaveBeenCalledTimes(1);
    finish({ ok: true, value: 'm1' });
    await waitFor(() => expect(useToast.getState().toast?.message).toBe('Op Iron is syncing to your other devices.'));
    expect(mockRouter.back).toHaveBeenCalledTimes(1);
  });

  it('unmounted (swiped away): navigates nowhere', async () => {
    let finish: (r: { ok: true; value: string }) => void = () => {};
    jest.mocked(syncToCloud).mockImplementationOnce(() => new Promise((res) => (finish = res)));
    await open('local');
    await fireEvent.press(screen.getByRole('button', { name: 'Sync to cloud' }));
    await screen.unmount();
    finish({ ok: true, value: 'm1' });
    await waitFor(() => expect(useToast.getState().toast?.message).toBe('Op Iron is syncing to your other devices.'));
    expect(mockRouter.back).not.toHaveBeenCalled();
  });
});
