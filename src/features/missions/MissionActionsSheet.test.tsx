import { fireEvent, screen, waitFor } from '@testing-library/react-native';
import * as Clipboard from 'expo-clipboard';
import { Share } from 'react-native';

import * as sharingApi from '@/features/sharing/api';
import { CALLSIGN_REQUIRED } from '@/features/sharing/api';
import { useToast } from '@/stores/toast';
import { END_CONFIRM, KEEP_A_COPY, LEAVE_WITHOUT_COPY, SIGN_IN_TO_SHARE } from '@/features/sharing/messages';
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
  endMissionOnServer: jest.fn(async () => ({
    ok: true,
    value: { state: 'ended', running: false, started_at: null, ended_at: null, runs_until: null, players: 2, seats: 9, op_pass_expires_at: null, op_pass_plan: null, op_pass_ends_sharing: false },
  })),
}));
const mockDims = { width: 390, height: 844, scale: 3, fontScale: 1 };
jest.mock('react-native/Libraries/Utilities/useWindowDimensions', () => ({ __esModule: true, default: () => mockDims }));

const ME = 'MEME-2345';
let mockCtx: ReturnType<typeof makeTestContext> | null = null;
const OWNER = 'RAVN-2345';

beforeEach(() => {
  jest.clearAllMocks();
  useToast.setState({ toast: null });
  useMissionIntent.setState({ intent: null });
  // The sheet goes, and asks, on the next frames: run them at once.
  jest.spyOn(globalThis, 'requestAnimationFrame').mockImplementation((cb) => {
    cb(0);
    return 0;
  });
  useAccount.setState({ user: { id: 'u', email: 'me@test', email_confirmed: true, public_id: ME, date_joined: '2026-01-01T00:00:00Z', subscription: null, op_passes: [] } as unknown as components['schemas']['User'] });
});

async function member(db: AppDb, missionId: string, publicId: string, isOwner: boolean) {
  const data = { mission_id: missionId, public_id: publicId, callsign: publicId, is_owner: isOwner ? 1 : 0, state: 'active', departure_reason: '', joined_at: '2026-11-20T00:00:00Z' };
  await db.execute('INSERT OR REPLACE INTO ps_data__synced_mission_members (id, data) VALUES (?, ?)', [`${missionId}-${publicId}`, JSON.stringify(data)]);
}

async function open(role: 'local' | 'owner' | 'member', run: 'running' | 'ended' = 'ended', joinCode: string | null = null) {
  const ctx = makeTestContext({ synced: true });
  mockCtx = ctx;
  const r = await createMission(ctx, { name: 'Op Iron' });
  if (!r.ok) throw new Error('setup');
  if (role !== 'local') {
    await member(ctx.db, r.value.id, role === 'owner' ? ME : OWNER, true);
    if (role === 'member') await member(ctx.db, r.value.id, ME, false);
    await setRun(ctx.db, r.value.id, run);
    if (joinCode) await ctx.db.execute('UPDATE missions SET join_code = ? WHERE id = ?', [joinCode, r.value.id]);
  }
  await renderWithProviders(<MissionActionsSheet missionId={r.value.id} />, ctx);
  // Its rows are there once read: Delete for its host, Leave for a member.
  await screen.findByRole('button', { name: role === 'member' ? 'Leave' : 'Delete' });
  return r.value.id;
}

const rows = () => screen.getAllByRole('button').map((b) => b.props.accessibilityLabel).filter((l) => l !== 'Close');

it("a mission only on this device: Rename, Delete and Start sharing, no Team; Start sharing goes back for Missions to do", async () => {
  const id = await open('local');
  expect(screen.getByText('Op Iron')).toBeTruthy();
  expect(rows()).toEqual(['Rename', 'Delete', 'Start sharing']);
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
  expect(rows()).toEqual(['Rename', 'Delete', 'Start sharing']);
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
  expect(rows()).toEqual(['Rename', 'Delete', 'Start sharing']);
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
  expect(rows()).toEqual(['Rename', 'Delete', 'Start sharing']);
  await fireEvent.press(screen.getByRole('button', { name: 'Start sharing' }));
  await fireEvent.press(screen.getByRole('button', { name: 'Sign in' }));
  await waitFor(() => expect(mockRouter.push).toHaveBeenCalledWith({ pathname: '/account/sign-in', params: { from: 'menu' } }));
  expect(mockRouter.back).toHaveBeenCalled();
});
