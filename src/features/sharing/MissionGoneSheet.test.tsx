import { act, fireEvent, screen, waitFor } from '@testing-library/react-native';

import { createMission } from '@/features/missions/commands';
import { makeTestContext } from '@/lib/db/test-database';
import { renderWithProviders } from '@/test-utils/render';

import { MissionGoneSheet } from './MissionGoneSheet';
import { addNotice } from './notices';

const mockRouter = { back: jest.fn(), replace: jest.fn(), canGoBack: jest.fn(() => true) };
const mockNavigation = { setOptions: jest.fn() };
jest.mock('expo-router', () => ({ useRouter: () => mockRouter, useNavigation: () => mockNavigation }));

beforeEach(() => {
  jest.clearAllMocks();
  mockRouter.canGoBack.mockReturnValue(true);
  jest.spyOn(global, 'requestAnimationFrame').mockImplementation((cb) => {
    cb(0);
    return 0;
  });
});
afterEach(() => jest.restoreAllMocks());

/** Op Iron gone from this account with a notice saying why; with `copy`, its copy is on the device. */
async function gone(reason: 'removed' | 'force_removed' | 'mission_deleted', { copy }: { copy: boolean }) {
  const ctx = makeTestContext();
  const r = await createMission(ctx, { name: 'Op Iron' });
  const c = copy ? await createMission(ctx, { name: 'Op Iron' }) : null;
  if (!r.ok || (c && !c.ok)) throw new Error('setup');
  const copyId = c && c.ok ? c.value.id : null;
  await addNotice(ctx.db, { missionId: r.value.id, missionName: 'Op Iron', reason, departedAt: '', now: Date.now() });
  await ctx.db.execute('INSERT INTO departed_missions (id, mission_id, departed_at, created_at, copy_id) VALUES (?, ?, ?, ?, ?)', [r.value.id, r.value.id, '', 1, copyId]);
  await renderWithProviders(<MissionGoneSheet missionId={r.value.id} reason={reason} name="Op Iron" copyId={copyId} />, ctx);
  return { ctx, missionId: r.value.id, copyId };
}

const unread = (ctx: ReturnType<typeof makeTestContext>) => ctx.db.getAll('SELECT 1 FROM sharing_notices WHERE dismissed_at IS NULL');

describe('MissionGoneSheet', () => {
  it('removed with a copy: says so without saying who, with Go to Missions and Open my copy, and no ✕', async () => {
    await gone('removed', { copy: true });
    expect(screen.getByRole('header', { name: 'Removed from mission' })).toBeTruthy();
    expect(screen.getByText("You've been removed from Op Iron. Your copy is kept on this device: open it to keep working, or go to Missions.")).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Go to Missions' })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Open my copy' })).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Close' })).toBeNull();
  });

  it('Open my copy closes the sheet, opens the copy in the map\'s place and marks the notice read', async () => {
    const { ctx, copyId } = await gone('removed', { copy: true });
    await fireEvent.press(screen.getByRole('button', { name: 'Open my copy' }));
    expect(mockRouter.back).toHaveBeenCalledTimes(1);
    expect(mockRouter.replace).toHaveBeenCalledWith({ pathname: '/missions/[missionId]', params: { missionId: copyId } });
    await waitFor(async () => expect(await unread(ctx)).toHaveLength(0));
  });

  it('force removed (no copy): only Go to Missions, which closes the sheet and the map', async () => {
    const { ctx } = await gone('force_removed', { copy: false });
    expect(screen.getByText("You've been removed from Op Iron. Go to Missions to open another mission.")).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Open my copy' })).toBeNull();
    await fireEvent.press(screen.getByRole('button', { name: 'Go to Missions' }));
    expect(mockRouter.back).toHaveBeenCalledTimes(2);
    expect(mockRouter.replace).not.toHaveBeenCalled();
    await waitFor(async () => expect(await unread(ctx)).toHaveLength(0));
  });

  it('deleted with a copy: says its host deleted it, and that the copy is saved to open', async () => {
    await gone('mission_deleted', { copy: true });
    expect(screen.getByRole('header', { name: 'Mission deleted' })).toBeTruthy();
    expect(screen.getByText('Op Iron was deleted by its host. A copy of this mission has been saved to your device. Open your copy to continue working.')).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Open my copy' })).toBeTruthy();
  });

  it('deleted with no copy: says its host deleted it, and to go to Missions', async () => {
    await gone('mission_deleted', { copy: false });
    expect(screen.getByText('Op Iron was deleted by its host. Go to Missions to open another mission.')).toBeTruthy();
  });

  it('Go to Missions when the map is the stack root: the list takes its place', async () => {
    mockRouter.canGoBack.mockReturnValue(false);
    await gone('mission_deleted', { copy: false });
    expect(screen.getByRole('header', { name: 'Mission deleted' })).toBeTruthy();
    await fireEvent.press(screen.getByRole('button', { name: 'Go to Missions' }));
    expect(mockRouter.back).toHaveBeenCalledTimes(1);
    expect(mockRouter.replace).toHaveBeenCalledWith('/');
  });

  it('closed any other way (a swipe, the back button): Go to Missions, as there is no staying', async () => {
    const { ctx } = await gone('removed', { copy: false });
    // The sheet went without an answer: the map behind it goes too.
    await act(async () => screen.unmount());
    expect(mockRouter.back).toHaveBeenCalledTimes(1);
    await waitFor(async () => expect(await unread(ctx)).toHaveLength(0));
  });

  it('a copy made after it opened is offered too', async () => {
    const ctx = makeTestContext();
    const r = await createMission(ctx, { name: 'Op Iron' });
    const c = await createMission(ctx, { name: 'Op Iron' });
    if (!r.ok || !c.ok) throw new Error('setup');
    await addNotice(ctx.db, { missionId: r.value.id, missionName: 'Op Iron', reason: 'removed', departedAt: '', now: Date.now() });
    await ctx.db.execute('INSERT INTO departed_missions (id, mission_id, departed_at, created_at, copy_id) VALUES (?, ?, ?, ?, ?)', [r.value.id, r.value.id, '', 1, null]);
    await renderWithProviders(<MissionGoneSheet missionId={r.value.id} reason="removed" name="Op Iron" copyId={null} />, ctx);
    expect(screen.queryByRole('button', { name: 'Open my copy' })).toBeNull();
    await act(async () => {
      await ctx.db.execute('UPDATE departed_missions SET copy_id = ? WHERE mission_id = ?', [c.value.id, r.value.id]);
    });
    expect(await screen.findByRole('button', { name: 'Open my copy' })).toBeTruthy();
  });
});
