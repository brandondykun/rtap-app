/**
 * @jest-environment node
 */
import { makeTestContext } from '@/lib/db/test-database';

import { insertRows } from '@/lib/db/insert-rows';

import { acknowledgeProblem, clearProblem, dismissProblem, pruneProblems, recordProblems, replaceProblems, RESTORE_REFUSED, type SyncProblem } from './problems';

const problem = (changes: Partial<SyncProblem> = {}): SyncProblem => ({
  rowId: 'i1',
  table: 'map_items',
  missionId: 'm1',
  code: 'too_long',
  field: 'name',
  detail: null,
  createdAt: 5,
  ...changes,
});

const stored = (db: { getAll: <T>(sql: string) => Promise<T[]> }) => db.getAll<Record<string, unknown>>('SELECT * FROM sync_problems ORDER BY id');

describe('sync problems', () => {
  it('records problems by row id, then clears one', async () => {
    const { db } = makeTestContext({ synced: true });
    await recordProblems(db, [problem(), problem({ rowId: 'm1', table: 'missions', field: null, code: 'row_deleted', detail: 'gone' })]);
    expect(await stored(db)).toEqual([
      { id: 'i1', table_name: 'map_items', mission_id: 'm1', code: 'too_long', field: 'name', detail: null, created_at: 5, app_version: null, acknowledged_at: null },
      { id: 'm1', table_name: 'missions', mission_id: 'm1', code: 'row_deleted', field: null, detail: 'gone', created_at: 5, app_version: null, acknowledged_at: null },
    ]);
    await clearProblem(db, 'i1');
    expect((await stored(db)).map((r) => r.id)).toEqual(['m1']);
  });

  it('replaces every recorded problem with a new set (a file pre-check, run again)', async () => {
    const { db } = makeTestContext();
    await recordProblems(db, [problem(), problem({ rowId: 'i2' })]);
    await replaceProblems(db, [problem({ rowId: 'i3', createdAt: 9 })]);
    expect((await stored(db)).map((r) => [r.id, r.created_at])).toEqual([['i3', 9]]);
    await replaceProblems(db, []);
    expect(await stored(db)).toEqual([]);
  });

  it('replaces the older problem of the same row', async () => {
    const { db } = makeTestContext({ synced: true });
    await recordProblems(db, [problem()]);
    await recordProblems(db, [problem({ code: 'invalid_json', field: 'geometry', createdAt: 9 })]);
    const rows = await stored(db);
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({ code: 'invalid_json', field: 'geometry', created_at: 9 });
  });

  it('records nothing for an empty list', async () => {
    const { db } = makeTestContext({ synced: true });
    await recordProblems(db, []);
    expect(await stored(db)).toEqual([]);
  });

  it('prunes the problems of rows that no longer exist, keeping those still there and any restore_refused', async () => {
    const { db } = makeTestContext({ synced: true });
    await insertRows(db, 'missions', [{ id: 'm1', name: 'One', created_at: 1, updated_at: 1 }]);
    const item = (id: string) => ({ id, mission_id: 'm1', kind: 'point', geometry: '{}', created_at: 1, updated_at: 1 });
    await insertRows(db, 'map_items', [item('i1'), item('i2')]);
    await recordProblems(db, [
      problem(),
      problem({ rowId: 'm1', table: 'missions', field: null }),
      problem({ rowId: 'gone-item' }),
      problem({ rowId: 'gone-overlay', table: 'overlays' }),
      // An overlay with an item's id: the table matters, not just the id.
      problem({ rowId: 'i2', table: 'overlays' }),
      problem({ rowId: 'restored-gone', code: RESTORE_REFUSED, field: null }),
    ]);

    await pruneProblems(db);

    expect((await stored(db)).map((r) => [r.id, r.table_name])).toEqual([
      ['i1', 'map_items'],
      ['m1', 'missions'],
      ['restored-gone', 'map_items'],
    ]);
  });

  it('dismisses a problem, but never a restore_refused one', async () => {
    const { db } = makeTestContext({ synced: true });
    await recordProblems(db, [problem(), problem({ rowId: 'r1', code: RESTORE_REFUSED, field: null })]);

    expect(await dismissProblem(db, 'i1')).toBe(true);
    expect(await dismissProblem(db, 'r1')).toBe(false);
    expect(await dismissProblem(db, 'nothing')).toBe(false);

    expect((await stored(db)).map((r) => r.id)).toEqual(['r1']);
  });

  it('acknowledges only a restore_refused problem, once, and keeps it', async () => {
    const { db } = makeTestContext({ synced: true });
    await recordProblems(db, [problem(), problem({ rowId: 'r1', code: RESTORE_REFUSED, field: null })]);

    expect(await acknowledgeProblem(db, 'i1', 7)).toBe(false);
    expect(await acknowledgeProblem(db, 'r1', 7)).toBe(true);
    expect(await acknowledgeProblem(db, 'r1', 8)).toBe(false);

    expect((await stored(db)).map((r) => [r.id, r.acknowledged_at])).toEqual([
      ['i1', null],
      ['r1', 7],
    ]);
  });
});
