/**
 * @jest-environment node
 */
import { firstValueFrom, type Observable, type Subscription } from 'rxjs';

import { insertRows } from '@/lib/db/insert-rows';
import { makeTestContext } from '@/lib/db/test-database';
import { recordProblems } from '@/lib/sync/problems';
import { emptyUploadQueue } from '@/lib/sync/test-fixtures';

import { observeItemMark, observeMissionActivity, observeMissionBadge, observeMissionMarks } from './repository';

const M1 = 'm1';
const M2 = 'm2';
const item = (id: string, mission: string, over: Record<string, string | number | null> = {}) => ({
  id,
  mission_id: mission,
  kind: 'point',
  geometry: '{"type":"Point","coordinates":[0,0]}',
  sidc: null,
  name: id,
  created_at: 1,
  updated_at: 1,
  ...over,
});
const problem = (rowId: string, table: string, missionId: string) => ({ rowId, table, missionId, code: 'too_long', field: 'name', detail: null, createdAt: 5 });

/** Latest value of an observable, once `predicate` accepts it (rejects after 3 s). */
function until<T>(obs: Observable<T>, predicate: (value: T) => boolean): Promise<T> {
  return new Promise((resolve, reject) => {
    let sub: Subscription | undefined;
    const timer = setTimeout(() => {
      sub?.unsubscribe();
      reject(new Error('Timed out waiting for the observable'));
    }, 3000);
    sub = obs.subscribe({
      next: (value) => {
        if (!predicate(value)) return;
        clearTimeout(timer);
        setTimeout(() => sub?.unsubscribe());
        resolve(value);
      },
      error: reject,
    });
  });
}

async function syncedFile() {
  const { db } = makeTestContext({ synced: true });
  await insertRows(db, 'missions', [
    { id: M1, name: 'One', created_at: 1, updated_at: 1 },
    { id: M2, name: 'Two', created_at: 1, updated_at: 1 },
  ]);
  await emptyUploadQueue(db);
  return db;
}

describe('sync state', () => {
  it('marks a new item waiting, then synced once its upload completes (watch hears ps_crud)', async () => {
    const db = await syncedFile();
    const states: (string | null)[] = [];
    const sub = observeItemMark(db, 'i1', true).subscribe((s) => states.push(s.mark));
    // Not on the phone yet: no mark (never "Synced" for something that isn't there).
    await until(observeItemMark(db, 'i1', true), (s) => s.mark === null);
    await insertRows(db, 'map_items', [item('i1', M1)]);
    await until(observeItemMark(db, 'i1', true), (s) => s.mark === 'waiting');
    await emptyUploadQueue(db);
    await until(observeItemMark(db, 'i1', true), (s) => s.mark === 'synced');
    await new Promise((r) => setTimeout(r, 50));
    sub.unsubscribe();
    expect(states).toEqual([null, 'waiting', 'synced']);
  });

  it('a personal mission of a synced file (never shared) and its items get no mark: they sync with no one', async () => {
    const { db } = makeTestContext({ synced: true, allShared: false });
    await db.execute('INSERT INTO missions (id, name, created_at, updated_at) VALUES (?, ?, 1, 1)', ['p1', 'Personal']);
    await db.execute("INSERT INTO map_items (id, mission_id, kind, geometry, name, created_at, updated_at) VALUES ('pi', 'p1', 'point', '{}', 'P', 1, 1)");
    expect(await firstValueFrom(observeMissionMarks(db, true))).toEqual(new Map());
    expect((await firstValueFrom(observeItemMark(db, 'pi', true))).mark).toBeNull();
    // Nothing of it waits to upload either.
    expect(await db.getAll('SELECT id FROM ps_crud')).toEqual([]);
  });

  it('maps a PATCH (no mission_id in its data) to its mission', async () => {
    const db = await syncedFile();
    await insertRows(db, 'map_items', [item('i1', M1)]);
    await emptyUploadQueue(db);
    await db.execute("UPDATE map_items SET name = 'x' WHERE id = 'i1'");
    const marks = await until(observeMissionMarks(db, true), (m) => m.get(M1) === 'waiting');
    expect(marks.get(M2)).toBe('synced');
  });

  it('marks a problem fixing for the item and its mission, beating waiting', async () => {
    const db = await syncedFile();
    await insertRows(db, 'map_items', [item('i1', M1)]);
    await recordProblems(db, [problem('i1', 'map_items', M1)]);
    const mark = await until(observeItemMark(db, 'i1', true), (s) => s.mark === 'fixing');
    expect(mark.problem).toMatchObject({ rowId: 'i1', code: 'too_long' });
    const marks = await firstValueFrom(observeMissionMarks(db, true));
    expect(marks.get(M1)).toBe('fixing');
    expect(marks.get(M2)).toBe('synced');
    expect(await firstValueFrom(observeMissionBadge(db, M1, true))).toBe('fixing');
  });

  it('rolls overlays and links up to their mission and counts waiting items by kind', async () => {
    const db = await syncedFile();
    await insertRows(db, 'map_items', [
      item('u1', M1, { kind: 'point', sidc: null }),
      item('l1', M1, { kind: 'line' }),
      item('l2', M1, { kind: 'line' }),
      item('p1', M2, { kind: 'polygon' }),
    ]);
    await insertRows(db, 'overlays', [{ id: 'o1', mission_id: M1, name: 'Phase 1', sort_order: 0, created_at: 1, updated_at: 1 }]);
    await insertRows(db, 'map_item_overlays', [{ id: 'k1', mission_id: M1, map_item_id: 'l1', overlay_id: 'o1', created_at: 1 }]);
    const activity = await until(observeMissionActivity(db, M1, true), (a) => a.waiting.length === 5);
    expect(activity.waiting.filter((r) => r.category === 'overlay').map((r) => r.name)).toEqual(['Phase 1', 'Phase 1']);
    expect(activity.fixing).toEqual([]);
    const other = await firstValueFrom(observeMissionActivity(db, M2, true));
    expect(other.waiting.map((r) => r.itemId)).toEqual(['p1']);
  });

  it('lists a fixing row with its problem and name', async () => {
    const db = await syncedFile();
    await emptyUploadQueue(db);
    await insertRows(db, 'map_items', [item('i1', M1, { name: 'Alpha' })]);
    await recordProblems(db, [problem('i1', 'map_items', M1)]);
    const activity = await until(observeMissionActivity(db, M1, true), (a) => a.fixing.length === 1);
    expect(activity.fixing[0]).toMatchObject({ itemId: 'i1', category: 'unit', name: 'Alpha', deleted: null, gone: false, problem: { code: 'too_long' } });
    expect(activity.waiting).toEqual([]);
  });

  it('marks a fixing row whose row is no longer on the device as gone', async () => {
    const db = await syncedFile();
    await recordProblems(db, [problem('gone', 'map_items', M1)]);
    const activity = await until(observeMissionActivity(db, M1, true), (a) => a.fixing.length === 1);
    expect(activity.fixing[0]).toMatchObject({ itemId: 'gone', gone: true });
  });

  it('shows nothing on an unsynced file, except its problems', async () => {
    const { db } = makeTestContext();
    await insertRows(db, 'missions', [{ id: M1, name: 'One', created_at: 1, updated_at: 1 }]);
    await insertRows(db, 'map_items', [item('i1', M1)]);
    expect((await firstValueFrom(observeMissionMarks(db, false))).size).toBe(0);
    expect(await firstValueFrom(observeItemMark(db, 'i1', false))).toEqual({ mark: null, problem: null });
    expect(await firstValueFrom(observeMissionBadge(db, M1, false))).toBeNull();
    await recordProblems(db, [problem('i1', 'map_items', M1)]);
    expect(await until(observeMissionBadge(db, M1, false), (b) => b === 'fixing')).toBe('fixing');
    expect((await firstValueFrom(observeItemMark(db, 'i1', false))).mark).toBe('fixing');
  });

  it('keeps a mission waiting while the delete of an item, overlay or link is queued', async () => {
    const db = await syncedFile();
    await insertRows(db, 'map_items', [item('i1', M1)]);
    await insertRows(db, 'overlays', [{ id: 'o1', mission_id: M1, name: 'P', sort_order: 0, created_at: 1, updated_at: 1 }]);
    await insertRows(db, 'map_item_overlays', [{ id: 'k1', mission_id: M1, map_item_id: 'i1', overlay_id: 'o1', created_at: 1 }]);
    await emptyUploadQueue(db);
    for (const [table, id] of [['map_item_overlays', 'k1'], ['overlays', 'o1'], ['map_items', 'i1']]) {
      await db.execute(`DELETE FROM ${table} WHERE id = ?`, [id]);
    }
    const activity = await until(observeMissionActivity(db, M1, true), (a) => a.waiting.length === 3);
    expect(activity.waiting.map((r) => r.itemId).sort()).toEqual(['i1', 'k1', 'o1']);
    // Their names and kinds are gone: what was deleted is told by its table.
    expect(Object.fromEntries(activity.waiting.map((r) => [r.itemId, [r.name, r.deleted]]))).toEqual({ i1: ['', 'item'], o1: ['', 'overlay'], k1: ['', 'link'] });
    expect((await firstValueFrom(observeMissionMarks(db, true))).get(M1)).toBe('waiting');
    expect(await firstValueFrom(observeMissionBadge(db, M2, true))).toBe('synced');
    await emptyUploadQueue(db);
    expect(await until(observeMissionBadge(db, M1, true), (b) => b === 'synced')).toBe('synced');
  });

  it('needs no mark for a queued delete of a mission', async () => {
    const db = await syncedFile();
    await db.execute('DELETE FROM missions WHERE id = ?', [M2]);
    const marks = await firstValueFrom(observeMissionMarks(db, true));
    expect([...marks.keys()]).toEqual([M1]);
    expect(marks.get(M1)).toBe('synced');
  });
});
