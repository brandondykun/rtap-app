import { fireEvent, screen, waitFor } from '@testing-library/react-native';

import { useMissionIntent } from '@/features/sharing/mission-intent';
import { setRun } from '@/features/sharing/team-fixtures';
import type { AppDb } from '@/lib/db/app-db';
import { makeTestContext } from '@/lib/db/test-database';
import type { components } from '@/lib/api/schema';
import { useAccount } from '@/stores/account';
import { renderWithProviders } from '@/test-utils/render';

import { createMission } from './commands';
import { MissionActionsSheet } from './MissionActionsSheet';

const mockRouter = { back: jest.fn(), push: jest.fn() };
const mockNavigation = { setOptions: jest.fn() };
jest.mock('expo-router', () => ({ useRouter: () => mockRouter, useNavigation: () => mockNavigation }));
const mockDims = { width: 390, height: 844, scale: 3, fontScale: 1 };
jest.mock('react-native/Libraries/Utilities/useWindowDimensions', () => ({ __esModule: true, default: () => mockDims }));

const ME = 'MEME-2345';
const OWNER = 'RAVN-2345';

beforeEach(() => {
  jest.clearAllMocks();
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

async function open(role: 'local' | 'owner' | 'member', run: 'running' | 'ended' = 'ended') {
  const ctx = makeTestContext({ synced: true });
  const r = await createMission(ctx, { name: 'Op Iron' });
  if (!r.ok) throw new Error('setup');
  if (role !== 'local') {
    await member(ctx.db, r.value.id, role === 'owner' ? ME : OWNER, true);
    if (role === 'member') await member(ctx.db, r.value.id, ME, false);
    await setRun(ctx.db, r.value.id, run);
  }
  await renderWithProviders(<MissionActionsSheet missionId={r.value.id} />, ctx);
  await screen.findByRole('button', { name: 'Team' });
  return r.value.id;
}

const rows = () => screen.getAllByRole('button').map((b) => b.props.accessibilityLabel).filter((l) => l !== 'Close');

it("a mission only on this phone: Start sharing, Team, Rename, Delete; Start sharing goes back for Missions to do", async () => {
  const id = await open('local');
  expect(screen.getByText('Op Iron')).toBeTruthy();
  expect(rows()).toEqual(['Start sharing', 'Team', 'Rename', 'Delete']);
  await fireEvent.press(screen.getByRole('button', { name: 'Start sharing' }));
  expect(useMissionIntent.getState().intent).toMatchObject({ missionId: id, action: 'start' });
  expect(mockRouter.back).toHaveBeenCalled();
  // Gone at once, without its slide down, so Missions' confirm can show (iOS drops a dialog opened mid-slide).
  expect(mockNavigation.setOptions).toHaveBeenCalledWith({ animation: 'none' });
});

it('its host while sharing: Show mission code and Stop sharing instead of Start', async () => {
  await open('owner', 'running');
  expect(rows()).toEqual(['Show mission code', 'Stop sharing', 'Team', 'Rename', 'Delete']);
  await fireEvent.press(screen.getByRole('button', { name: 'Stop sharing' }));
  expect(useMissionIntent.getState().intent?.action).toBe('stop');
});

it('a member: Team and Leave', async () => {
  await open('member', 'running');
  expect(rows()).toEqual(['Team', 'Leave']);
});

it('Team opens in place of the sheet', async () => {
  const id = await open('local');
  await fireEvent.press(screen.getByRole('button', { name: 'Team' }));
  await waitFor(() => expect(mockRouter.push).toHaveBeenCalledWith({ pathname: '/team/[missionId]', params: { missionId: id } }));
  expect(mockRouter.back).toHaveBeenCalled();
});
