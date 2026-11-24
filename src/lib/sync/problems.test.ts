/**
 * @jest-environment node
 */
import { makeTestContext } from '@/lib/db/test-database';

import { clearProblem, recordProblems, replaceProblems, type SyncProblem } from './problems';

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
      { id: 'i1', table_name: 'map_items', mission_id: 'm1', code: 'too_long', field: 'name', detail: null, created_at: 5 },
      { id: 'm1', table_name: 'missions', mission_id: 'm1', code: 'row_deleted', field: null, detail: 'gone', created_at: 5 },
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
});
