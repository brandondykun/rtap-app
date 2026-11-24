import { act, fireEvent, screen, waitFor, within } from '@testing-library/react-native';

import { MenuHost } from '@/features/menus/MenuHost';
import { insertRows } from '@/lib/db/insert-rows';
import { makeTestContext } from '@/lib/db/test-database';
import { recordProblems, RESTORE_REFUSED } from '@/lib/sync/problems';
import { copyMissions, restoreOriginals } from '@/lib/sync/first-copy';
import { emptyUploadQueue, switchToSynced } from '@/lib/sync/test-fixtures';
import { INITIAL_DRAFT, useDraft } from '@/stores/draft';
import { INITIAL_MENU, useMenu } from '@/stores/menu';
import { DEFAULT_SETTINGS, useSettings } from '@/stores/settings';
import { renderWithProviders } from '@/test-utils/render';

import { waitingSummary } from './ActivityMenu';

jest.mock('expo-router', () => ({ useRouter: () => ({ push: jest.fn(), replace: jest.fn(), back: jest.fn(), canGoBack: () => true }) }));

const M1 = 'm1';
const item = (id: string, name: string, over: Record<string, string | number | null> = {}) => ({
  id,
  mission_id: M1,
  kind: 'point',
  geometry: '{"type":"Point","coordinates":[-77.0365,38.8977]}',
  sidc: null,
  name,
  created_at: 1,
  updated_at: 1,
  ...over,
});
const LINE = '{"type":"LineString","coordinates":[[-77.03,38.89],[-77.02,38.9]]}';
const tooLong = (rowId: string, table = 'map_items') => ({ rowId, table, missionId: M1, code: 'too_long', field: 'name', detail: null, createdAt: 5 });

beforeEach(() => {
  useMenu.setState(INITIAL_MENU);
  useDraft.setState(INITIAL_DRAFT);
  useSettings.setState(DEFAULT_SETTINGS);
});

/** A file with mission One, everything in it uploaded. */
async function file(synced: boolean) {
  const ctx = makeTestContext({ synced });
  await insertRows(ctx.db, 'missions', [{ id: M1, name: 'One', created_at: 1, updated_at: 1 }]);
  if (synced) await emptyUploadQueue(ctx.db);
  return ctx;
}

async function openActivity(ctx: ReturnType<typeof makeTestContext>) {
  await renderWithProviders(<MenuHost landscape={false} missionId={M1} />, ctx);
  await act(async () => useMenu.getState().openMenu('activity', {}));
  await screen.findByText('Activity');
}

describe('ActivityMenu', () => {
  it('says everything is synced when nothing waits or needs fixing', async () => {
    await openActivity(await file(true));
    expect(await screen.findByText('Everything is synced.')).toBeTruthy();
    expect(screen.queryByTestId('menu-section-Needs fixing')).toBeNull();
    expect(screen.queryByTestId('menu-section-Waiting to upload')).toBeNull();
  });

  it('tells an unsynced file with nothing to fix that its mission stays on the phone', async () => {
    await openActivity(await file(false));
    expect(await screen.findByText('This mission stays on this device. Subscribe to sync it.')).toBeTruthy();
  });

  it('lists what needs fixing (what happened and the fix) and what waits, with a count by kind', async () => {
    const ctx = await file(true);
    await insertRows(ctx.db, 'map_items', [item('u1', 'Alpha'), item('u2', 'Bravo'), item('u3', 'Charlie'), item('l1', 'PL Red', { kind: 'line', geometry: LINE })]);
    await insertRows(ctx.db, 'overlays', [{ id: 'o1', mission_id: M1, name: 'Phase 1', sort_order: 0, created_at: 1, updated_at: 1 }]);
    await recordProblems(ctx.db, [tooLong('u1')]);
    await openActivity(ctx);

    const fixing = within(await screen.findByTestId('menu-section-Needs fixing'));
    expect(fixing.getByText('Alpha')).toBeTruthy();
    expect(fixing.getByText('The unit "Alpha" in "One" has a name that\'s too long.')).toBeTruthy();
    expect(fixing.getByText('Shorten its name to sync it.')).toBeTruthy();

    const waiting = within(screen.getByTestId('menu-section-Waiting to upload'));
    // Alpha is listed once, under Needs fixing.
    expect(waiting.getByText('2 units, 1 line')).toBeTruthy();
    for (const name of ['Bravo', 'Charlie', 'PL Red', 'Phase 1']) expect(waiting.getByText(name)).toBeTruthy();
    expect(waiting.queryByText('Alpha')).toBeNull();
    // An overlay has no item menu to open.
    expect(waiting.getByRole('button', { name: 'Bravo' })).toBeTruthy();
    expect(waiting.queryByRole('button', { name: 'Phase 1' })).toBeNull();
    expect(screen.queryByText('Everything is synced.')).toBeNull();
  });

  it("opens a row's item over Activity, with Back returning to it", async () => {
    const ctx = await file(true);
    await insertRows(ctx.db, 'map_items', [item('u1', 'Alpha')]);
    await recordProblems(ctx.db, [tooLong('u1')]);
    await openActivity(ctx);
    const fixing = within(await screen.findByTestId('menu-section-Needs fixing'));
    await fireEvent.press(fixing.getByRole('button', { name: 'Alpha' }));
    expect(useMenu.getState().stack.map((e) => e.id)).toEqual(['activity', 'unit.edit']);
    await fireEvent.press(await screen.findByLabelText('Back'));
    await waitFor(() => expect(useMenu.getState().stack.map((e) => e.id)).toEqual(['activity']));
    expect(await screen.findByTestId('menu-section-Needs fixing')).toBeTruthy();
  });

  it('names deleted rows by what was deleted, and does not open them', async () => {
    const ctx = await file(true);
    await insertRows(ctx.db, 'map_items', [item('u1', 'Alpha')]);
    await insertRows(ctx.db, 'overlays', [{ id: 'o1', mission_id: M1, name: 'Phase 1', sort_order: 0, created_at: 1, updated_at: 1 }]);
    await insertRows(ctx.db, 'map_item_overlays', [{ id: 'k1', mission_id: M1, map_item_id: 'u1', overlay_id: 'o1', created_at: 1 }]);
    await emptyUploadQueue(ctx.db);
    for (const [table, id] of [['map_item_overlays', 'k1'], ['overlays', 'o1'], ['map_items', 'u1']]) await ctx.db.execute(`DELETE FROM ${table} WHERE id = ?`, [id]);
    await openActivity(ctx);
    const waiting = within(await screen.findByTestId('menu-section-Waiting to upload'));
    expect(waiting.getByText('Deleted item')).toBeTruthy();
    expect(waiting.getByText('Deleted overlay')).toBeTruthy();
    expect(waiting.getByText('Removed from an overlay')).toBeTruthy();
    expect(waiting.queryAllByRole('button')).toEqual([]);
    // Nothing of a known kind waits, so no count.
    expect(screen.queryByTestId('activity-waiting-summary')).toBeNull();
  });

  it("tells screen readers a problem's fix as well as what happened", async () => {
    const ctx = await file(true);
    await insertRows(ctx.db, 'map_items', [item('u1', 'Alpha')]);
    await recordProblems(ctx.db, [tooLong('u1'), { ...tooLong('m1', 'missions'), code: 'row_deleted', field: null }]);
    await openActivity(ctx);
    const fixing = within(await screen.findByTestId('menu-section-Needs fixing'));
    expect(fixing.getByRole('button', { name: 'Alpha' }).props.accessibilityHint).toBe('The unit "Alpha" in "One" has a name that\'s too long. Shorten its name to sync it.');
    expect(fixing.getByLabelText('One').props.accessibilityHint).toBe('Your change to "One" wasn\'t saved: someone deleted it. Add it again if you still need it.');
  });

  it('dismisses a refused change: its problem is forgotten', async () => {
    const ctx = await file(true);
    await insertRows(ctx.db, 'map_items', [item('u1', 'Alpha')]);
    await emptyUploadQueue(ctx.db);
    await recordProblems(ctx.db, [{ ...tooLong('u1'), code: 'row_deleted', field: null }]);
    await openActivity(ctx);
    const fixing = within(await screen.findByTestId('menu-section-Needs fixing'));

    await fireEvent.press(fixing.getByRole('button', { name: 'Dismiss Alpha' }));

    await waitFor(() => expect(screen.queryByTestId('menu-section-Needs fixing')).toBeNull());
    expect(await ctx.db.getAll('SELECT id FROM sync_problems')).toEqual([]);
    expect(await screen.findByText('Everything is synced.')).toBeTruthy();
  });

  it('a problem whose item no longer exists has nothing to open, but can be dismissed', async () => {
    const ctx = await file(true);
    await recordProblems(ctx.db, [{ ...tooLong('gone'), code: 'row_deleted', field: null }]);
    await openActivity(ctx);
    const fixing = within(await screen.findByTestId('menu-section-Needs fixing'));
    expect(fixing.getAllByRole('button').map((b) => b.props.accessibilityLabel)).toEqual(['Dismiss Unit']);
  });

  it('a restored copy refused again, kept on this phone, cannot be dismissed', async () => {
    const ctx = await file(true);
    await recordProblems(ctx.db, [{ ...tooLong('r1', 'missions'), code: RESTORE_REFUSED, field: null }]);
    await openActivity(ctx);
    const fixing = within(await screen.findByTestId('menu-section-Needs fixing'));
    expect(fixing.getByText("Keep this account on this device and contact support to get it back.")).toBeTruthy();
    expect(fixing.queryAllByRole('button')).toEqual([]);
  });

  it('a problem on a restored copy whose mission still has originals cannot be dismissed, whatever its code', async () => {
    const ctx = makeTestContext();
    await insertRows(ctx.db, 'missions', [{ id: M1, name: 'One', created_at: 1, updated_at: 1 }]);
    await insertRows(ctx.db, 'map_items', [item('u1', 'Alpha')]);
    await switchToSynced(ctx.db);
    await copyMissions(ctx.db);
    await emptyUploadQueue(ctx.db);
    await restoreOriginals(ctx.db, ['u1']);
    const copy = (await ctx.db.getOptional<{ id: string }>('SELECT id FROM sync_restored_rows'))!.id;
    await recordProblems(ctx.db, [{ ...tooLong(copy), code: 'row_deleted', field: null }]);
    await openActivity({ ...ctx, synced: true });
    const fixing = within(await screen.findByTestId('menu-section-Needs fixing'));
    expect(fixing.getByText(/someone deleted it/)).toBeTruthy();
    expect(fixing.queryByRole('button', { name: /^Dismiss/ })).toBeNull();
  });

  it('a file that does not sync yet offers no Dismiss: its problems are its pre-check, fixed by editing', async () => {
    const ctx = await file(false);
    await insertRows(ctx.db, 'map_items', [item('u1', 'Alpha')]);
    await recordProblems(ctx.db, [tooLong('u1')]);
    await openActivity(ctx);
    const fixing = within(await screen.findByTestId('menu-section-Needs fixing'));
    expect(fixing.queryByRole('button', { name: 'Dismiss Alpha' })).toBeNull();
  });

  it('shows only the problems on a file that does not sync', async () => {
    const ctx = await file(false);
    await insertRows(ctx.db, 'map_items', [item('u1', 'Alpha'), item('u2', 'Bravo')]);
    await recordProblems(ctx.db, [tooLong('u1')]);
    await openActivity(ctx);
    expect(await screen.findByTestId('menu-section-Needs fixing')).toBeTruthy();
    expect(screen.queryByTestId('menu-section-Waiting to upload')).toBeNull();
    expect(screen.queryByText('This mission stays on this device. Subscribe to sync it.')).toBeNull();
  });
});

describe('waitingSummary', () => {
  it('counts each kind with something waiting, in toolbar order, singular or plural', () => {
    expect(waitingSummary({ unit: 2, point: 0, line: 1, polygon: 0 })).toBe('2 units, 1 line');
    expect(waitingSummary({ unit: 0, point: 1, line: 0, polygon: 3 })).toBe('1 point, 3 polygons');
    expect(waitingSummary({ unit: 0, point: 0, line: 0, polygon: 0 })).toBe('');
  });
});
