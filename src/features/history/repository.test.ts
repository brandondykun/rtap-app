/**
 * @jest-environment node
 */
import { firstValueFrom, type Observable, type Subscription } from 'rxjs';

import type { AppDb } from '@/lib/db/app-db';
import { deleteRows, insertRows, type SqlValue } from '@/lib/db/insert-rows';
import { makeTestContext } from '@/lib/db/test-database';
import { emptyUploadQueue } from '@/lib/sync/test-fixtures';

import { HISTORY_DAYS } from './device-log';
import { lastSyncedAt, observeHistory } from './repository';
import type { HistoryRow } from './rows';

const DAY = 86_400_000;
const NOW = 1_800_000_000_000;
const M1 = 'm1';
const M2 = 'm2';
const ME = 'ME0000001';

const item = (id: string, mission: string, over: Record<string, SqlValue> = {}) => ({
  id,
  mission_id: mission,
  kind: 'point',
  geometry: '{"type":"Point","coordinates":[0,0]}',
  sidc: null,
  name: id,
  created_at: NOW - 60_000,
  updated_at: NOW - 60_000,
  ...over,
});

/** Latest value of an observable, once `predicate` accepts it (rejects after 3 s). */
function until<T>(obs: Observable<T>, predicate: (value: T) => boolean): Promise<T> {
  return new Promise((resolve, reject) => {
    let sub: Subscription | undefined;
    let last: T | undefined;
    const timer = setTimeout(() => {
      sub?.unsubscribe();
      reject(new Error(`Timed out waiting for the observable; last value: ${JSON.stringify(last)}`));
    }, 3000);
    sub = obs.subscribe({
      next: (value) => {
        last = value;
        if (!predicate(value)) return;
        clearTimeout(timer);
        setTimeout(() => sub?.unsubscribe());
        resolve(value);
      },
      error: reject,
    });
  });
}

type ServerEvent = {
  id: string;
  mission_id?: string;
  actor_public_id?: string;
  actor_callsign?: string;
  occurred_at: number;
  subject?: string;
  subject_id: string;
  action?: string;
  changed_fields?: string;
  new_values?: string;
  subject_name?: string;
  item_kind?: string;
  sidc?: string | null;
};

/** Writes events as the sync service does: straight into the synced table's storage, bypassing the upload queue. */
async function serverEvents(db: AppDb, events: ServerEvent[]): Promise<void> {
  for (const e of events) {
    const data = {
      mission_id: M1,
      actor_public_id: 'OTHER0001',
      actor_callsign: 'BRAVO',
      subject: 'map_item',
      action: 'created',
      changed_fields: '[]',
      new_values: '{}',
      subject_name: '',
      item_kind: 'point',
      sidc: null,
      ...e,
    };
    const { id, ...rest } = data;
    await db.execute('INSERT INTO ps_data__synced_mission_events (id, data) VALUES (?, ?)', [id, JSON.stringify(rest)]);
  }
}

const deviceEntry = (id: string, over: Record<string, SqlValue> = {}) => ({
  id,
  mission_id: M1,
  subject: 'map_item',
  subject_id: `item-${id}`,
  action: 'created',
  changed_fields: '[]',
  new_values: '{}',
  subject_name: `Dev ${id}`,
  item_kind: 'point',
  sidc: null,
  occurred_at: NOW - 1000,
  ...over,
});

async function syncedFile(m1CreatedAt = NOW - DAY, m2CreatedAt = NOW - DAY): Promise<AppDb> {
  const { db } = makeTestContext({ synced: true });
  await insertRows(db, 'missions', [
    { id: M1, name: 'One', created_at: m1CreatedAt, updated_at: m1CreatedAt },
    { id: M2, name: 'Two', created_at: m2CreatedAt, updated_at: m2CreatedAt },
  ]);
  await emptyUploadQueue(db);
  return db;
}

const opts = (over: Partial<{ limit: number; selfPublicId: string | null; now: number }> = {}) => ({ limit: 50, selfPublicId: ME, now: NOW, ...over });
const texts = (rows: HistoryRow[]) => rows.map((r) => `${r.actor} ${r.text}${r.waiting ? ' [waiting]' : ''}`);

describe('observeHistory', () => {
  it('merges server, queue and device entries newest first', async () => {
    const db = await syncedFile();
    await serverEvents(db, [
      { id: '1', occurred_at: NOW - 5000, subject_id: 's1', subject_name: 'Alpha' },
      { id: '2', occurred_at: NOW - 4000, subject_id: 's2', subject_name: 'Mine', actor_public_id: ME, actor_callsign: 'ME' },
    ]);
    await insertRows(db, 'map_items', [item('q1', M1, { name: 'Queued', created_at: NOW - 3000, updated_at: NOW - 3000 })]);
    await insertRows(db, 'activity_log', [deviceEntry('d1', { occurred_at: NOW - 2000 })]);

    const history = await until(observeHistory(db, M1, opts()), (h) => h.rows.length === 4);

    expect(texts(history.rows)).toEqual(['You added Dev d1', 'You added Queued [waiting]', 'You added Mine', 'BRAVO added Alpha']);
    expect(history.rows.map((r) => r.key)).toEqual(['d:d1', expect.stringMatching(/^q:\d+$/), 's:2', 's:1']);
    expect(history.more).toBe(false);
    expect(history.missionOlderThanWindow).toBe(false);
  });

  it('queue rows are scoped to the mission', async () => {
    const db = await syncedFile();
    await insertRows(db, 'map_items', [item('a', M1, { name: 'InOne' }), item('b', M2, { name: 'InTwo' })]);
    await db.execute('DELETE FROM missions WHERE id = ?', [M2]);

    const one = await firstValueFrom(observeHistory(db, M1, opts()));
    expect(texts(one.rows)).toEqual(['You added InOne [waiting]']);
    const two = await firstValueFrom(observeHistory(db, M2, opts()));
    // The queued mission DELETE is not a row; the item's PUT still is.
    expect(texts(two.rows)).toEqual(['You added InTwo [waiting]']);
  });

  it('a queued change reads its fields from its data and its names from the current rows', async () => {
    const db = await syncedFile();
    await insertRows(db, 'map_items', [item('i1', M1, { name: 'Alpha' })]);
    await insertRows(db, 'overlays', [
      { id: 'o1', mission_id: M1, name: 'Phase 1', sort_order: 0, created_at: NOW - 60_000, updated_at: NOW - 60_000 },
      { id: 'o2', mission_id: M1, name: 'Gone', sort_order: 1, created_at: NOW - 60_000, updated_at: NOW - 60_000 },
    ]);
    await emptyUploadQueue(db);
    await db.execute('UPDATE map_items SET notes = ?, updated_at = ? WHERE id = ?', ['hi', NOW - 3000, 'i1']);
    await insertRows(db, 'map_item_overlays', [{ id: 'k1', mission_id: M1, map_item_id: 'i1', overlay_id: 'o1', created_at: NOW - 2000 }]);
    await db.execute('DELETE FROM overlays WHERE id = ?', ['o2']);

    const history = await until(observeHistory(db, M1, opts()), (h) => h.rows.length === 3);

    expect(texts(history.rows.slice(1))).toEqual(['You added Alpha to Phase 1 [waiting]', 'You edited notes on Alpha [waiting]']);
    // The deleted overlay's name is gone with its row.
    expect(history.rows[0]).toMatchObject({ actor: 'You', subject: 'overlay', subjectId: 'o2', waiting: true, at: NOW });
  });

  it('reads at most limit rows per source', async () => {
    const db = await syncedFile();
    await db.execute(
      `WITH RECURSIVE n(i) AS (SELECT 1 UNION ALL SELECT i + 1 FROM n WHERE i < 5000)
       INSERT INTO ps_data__synced_mission_events (id, data)
       SELECT CAST(i AS TEXT), json_object('mission_id', ?, 'actor_public_id', 'OTHER0001', 'actor_callsign', 'BRAVO',
         'occurred_at', ? - i * 1000, 'subject', 'map_item', 'subject_id', 'x' || i, 'action', 'created',
         'changed_fields', '[]', 'new_values', '{}', 'subject_name', 'N' || i, 'item_kind', 'point') FROM n`,
      [M1, NOW],
    );
    const watched: { sql: string; params: readonly unknown[] }[] = [];
    const spy: AppDb = { ...db, watch: (sql, params, tables) => (watched.push({ sql, params }), db.watch(sql, params, tables)) };

    const history = await firstValueFrom(observeHistory(spy, M1, opts({ limit: 50 })));

    expect(history.more).toBe(true);
    expect(history.rows).toHaveLength(50);
    expect(history.rows[0].text).toBe('added N1');
    const sources = watched.filter((w) => /mission_events|ps_crud|activity_log/.test(w.sql));
    expect(sources).toHaveLength(3);
    for (const w of sources) {
      expect(w.sql).toMatch(/LIMIT \?/);
      expect(w.params).toContain(51);
    }
  });

  it('reports more when the queue or the device log has more than limit', async () => {
    const db = await syncedFile();
    await insertRows(db, 'map_items', [item('a', M1), item('b', M1), item('c', M1)]);
    expect((await firstValueFrom(observeHistory(db, M1, opts({ limit: 2 })))).more).toBe(true);
    await emptyUploadQueue(db);
    await insertRows(db, 'activity_log', [deviceEntry('d1'), deviceEntry('d2'), deviceEntry('d3')]);
    const history = await firstValueFrom(observeHistory(db, M1, opts({ limit: 2 })));
    expect(history.more).toBe(true);
    expect(history.rows.length).toBeLessThanOrEqual(2);
  });

  it("a first copy's items show once, from the device log, and more counts only rows shown", async () => {
    const db = await syncedFile();
    const ids = Array.from({ length: 60 }, (_, i) => `c${i}`);
    // The device log's own "added" entries, then 60 newer moves, from before the file synced.
    await insertRows(db, 'activity_log', [
      ...ids.map((id, i) => deviceEntry(`a${i}`, { subject_id: id, subject_name: `Copy ${i}`, occurred_at: NOW - 200_000 - i * 100 })),
      ...ids.map((id, i) => deviceEntry(`m${i}`, { subject_id: id, action: 'updated', changed_fields: '["geometry"]', subject_name: `Copy ${i}`, occurred_at: NOW - 100_000 - i * 100 })),
    ]);
    // The first copy: every row queued as new (a PUT), and the server's "added" events by this account for those it has.
    await insertRows(db, 'map_items', ids.map((id, i) => item(id, M1, { name: `Copy ${i}`, created_at: NOW - 200_000 - i * 100, updated_at: NOW - 200_000 - i * 100 })));
    await serverEvents(db, ids.map((id, i) => ({ id: String(i + 1), occurred_at: NOW - 1000 - i, subject_id: id, subject_name: `Copy ${i}`, actor_public_id: ME, actor_callsign: 'ME' })));

    const page = await firstValueFrom(observeHistory(db, M1, opts({ limit: 50 })));
    expect(page.more).toBe(true);
    expect(texts(page.rows).filter((t) => t.includes('added'))).toEqual([]);
    expect(page.rows).toHaveLength(50);

    const all = await firstValueFrom(observeHistory(db, M1, opts({ limit: 200 })));
    expect(all.more).toBe(false);
    const added = texts(all.rows).filter((t) => t.includes('added'));
    expect(added).toEqual(ids.map((_, i) => `You added Copy ${i}`));
  });

  it('a page ends where a source with more stops: no older rows of another source past the gap', async () => {
    const db = await syncedFile();
    await db.execute(
      `WITH RECURSIVE n(i) AS (SELECT 1 UNION ALL SELECT i + 1 FROM n WHERE i < 60)
       INSERT INTO ps_data__synced_mission_events (id, data)
       SELECT CAST(i AS TEXT), json_object('mission_id', ?, 'actor_public_id', 'OTHER0001', 'actor_callsign', 'BRAVO',
         'occurred_at', ? - i * 1000, 'subject', 'map_item', 'subject_id', 'x' || i, 'action', 'created',
         'changed_fields', '[]', 'new_values', '{}', 'subject_name', 'N' || i, 'item_kind', 'point') FROM n`,
      [M1, NOW],
    );
    // Between the server's 55th and 56th: older than the 50 server rows on the first page.
    await insertRows(db, 'activity_log', [deviceEntry('d1', { subject_name: 'Between', occurred_at: NOW - 55_500 })]);

    const first = await firstValueFrom(observeHistory(db, M1, opts({ limit: 50 })));
    expect(first.more).toBe(true);
    expect(texts(first.rows)).not.toContain('You added Between');
    expect(texts(first.rows).at(-1)).toBe('BRAVO added N50');

    const next = await firstValueFrom(observeHistory(db, M1, opts({ limit: 100 })));
    const t = texts(next.rows);
    expect(t.indexOf('You added Between')).toBe(t.indexOf('BRAVO added N55') + 1);
  });

  it('a queued delete reads the name and kind its newest event or device entry had', async () => {
    const db = await syncedFile();
    await insertRows(db, 'map_items', [
      item('l1', M1, { kind: 'line', name: 'PL Red', geometry: '{"type":"LineString","coordinates":[[0,0],[1,1]]}' }),
      item('p1', M1, { name: 'Bridge', sidc: 'GFGPGPPK------X' }),
      item('u1', M1, { name: 'Alpha' }),
      item('g1', M1, { name: 'Ghost' }),
    ]);
    await insertRows(db, 'overlays', [{ id: 'o1', mission_id: M1, name: 'Fires', sort_order: 0, created_at: NOW - 60_000, updated_at: NOW - 60_000 }]);
    await insertRows(db, 'map_item_overlays', [{ id: 'k1', mission_id: M1, map_item_id: 'u1', overlay_id: 'o1', created_at: NOW - 60_000 }]);
    await emptyUploadQueue(db);
    await serverEvents(db, [
      { id: '1', occurred_at: NOW - 50_000, subject_id: 'l1', subject_name: 'Old', item_kind: 'line' },
      // A rename names the row as it was before; its new name, the last it had, is in its values.
      { id: '2', occurred_at: NOW - 40_000, subject_id: 'l1', subject_name: 'Old', item_kind: 'line', action: 'updated', changed_fields: '["name"]', new_values: '{"name":"PL Red"}' },
      { id: '3', occurred_at: NOW - 50_000, subject: 'map_item_overlay', subject_id: 'k1', subject_name: 'Alpha → Fires', item_kind: 'point' },
    ]);
    await insertRows(db, 'activity_log', [deviceEntry('d1', { subject_id: 'p1', subject_name: 'Bridge', sidc: 'GFGPGPPK------X', occurred_at: NOW - 30_000 })]);
    for (const [table, id] of [['map_item_overlays', 'k1'], ['map_items', 'l1'], ['map_items', 'p1'], ['map_items', 'g1']] as const) {
      await db.execute(`DELETE FROM ${table} WHERE id = ?`, [id]);
    }

    const history = await until(observeHistory(db, M1, opts()), (h) => h.rows.filter((r) => r.waiting).length === 4);
    const waiting = history.rows.filter((r) => r.waiting).map((r) => [r.subjectId, `${r.actor} ${r.text}`, r.category]);
    // A queued delete has no time of its own (all read as now): their order is not what this checks.
    expect(waiting.sort()).toEqual([
      // No history of its own anywhere: an item, not a unit.
      ['g1', 'You deleted an item', 'item'],
      ['k1', 'You removed Alpha from Fires', 'unit'],
      ['l1', 'You deleted PL Red', 'line'],
      ['p1', 'You deleted Bridge', 'point'],
    ]);
  });

  it('a queued rename reads the name before it and the new one', async () => {
    const db = await syncedFile();
    await insertRows(db, 'map_items', [item('i1', M1, { name: 'Alpha' })]);
    await insertRows(db, 'overlays', [{ id: 'o1', mission_id: M1, name: 'Friendly', sort_order: 0, created_at: NOW - 60_000, updated_at: NOW - 60_000 }]);
    await emptyUploadQueue(db);
    await db.execute('UPDATE map_items SET name = ?, updated_at = ? WHERE id = ?', ['Bravo', NOW - 3000, 'i1']);
    await db.execute('UPDATE overlays SET name = ?, updated_at = ? WHERE id = ?', ['Friendly overlay', NOW - 2000, 'o1']);
    await db.execute('UPDATE overlays SET name = ?, updated_at = ? WHERE id = ?', ['Friendlyy overlay', NOW - 1000, 'o1']);

    const history = await until(observeHistory(db, M1, opts()), (h) => h.rows.length === 3);

    expect(texts(history.rows)).toEqual([
      'You renamed the overlay Friendly overlay to Friendlyy overlay [waiting]',
      'You renamed the overlay Friendly to Friendly overlay [waiting]',
      'You renamed Alpha to Bravo [waiting]',
    ]);
  });

  it('a queued add is dated when the row was made, not at its last edit', async () => {
    const db = await syncedFile();
    await insertRows(db, 'overlays', [
      { id: 'o1', mission_id: M1, name: 'Friendly', sort_order: 0, created_at: NOW - 3 * 3_600_000, updated_at: NOW - 60_000 },
    ]);

    const history = await until(observeHistory(db, M1, opts()), (h) => h.rows.length === 1);

    expect(history.rows[0]).toMatchObject({ subjectId: 'o1', waiting: true, at: NOW - 3 * 3_600_000 });
  });

  it("a queued change to only bookkeeping (a delete moving the mission's saved time) isn't listed, as the server logs none", async () => {
    const db = await syncedFile();
    await insertRows(db, 'map_items', [item('p1', M1, { name: 'Bridge' })]);
    await emptyUploadQueue(db);
    // What deleting an item writes: the delete, and the mission's updated_at.
    await db.writeTransaction(async (tx) => {
      await deleteRows(tx, true, 'map_items', 'id = ?', ['p1'], NOW - 1000);
      await tx.execute('UPDATE missions SET updated_at = ? WHERE id = ?', [NOW - 1000, M1]);
    });

    const history = await until(observeHistory(db, M1, opts()), (h) => h.rows.some((r) => r.waiting));

    expect(texts(history.rows.filter((r) => r.waiting))).toEqual(['You deleted an item [waiting]']);
  });

  it('a queued delete shows at the time it was made, not now', async () => {
    const db = await syncedFile();
    await insertRows(db, 'map_items', [item('p1', M1, { name: 'Bridge' })]);
    await emptyUploadQueue(db);
    const deletedAt = NOW - 3 * 3_600_000;
    await db.writeTransaction((tx) => deleteRows(tx, true, 'map_items', 'id = ?', ['p1'], deletedAt));

    const history = await until(observeHistory(db, M1, opts()), (h) => h.rows.some((r) => r.waiting));

    expect(history.rows.filter((r) => r.waiting).map((r) => [r.subjectId, r.text, r.at])).toEqual([['p1', 'deleted an item', deletedAt]]);
  });

  it("a queue over the limit ends its page at its oldest kept change, whatever the queue's order", async () => {
    const db = await syncedFile();
    await serverEvents(db, [
      { id: '1', occurred_at: NOW - 20_000, subject_id: 's1', subject_name: 'S1' },
      { id: '2', occurred_at: NOW - 30_000, subject_id: 's2', subject_name: 'S2' },
      // Older than every queued change kept on the page: the next page's.
      { id: '3', occurred_at: NOW - 600_000, subject_id: 's3', subject_name: 'S3' },
    ]);
    await insertRows(db, 'map_items', [item('x1', M1, { name: 'Gone' }), item('x2', M1, { name: 'Old' })]);
    await emptyUploadQueue(db);
    // In queue order: an edit 9 minutes ago (over the limit of 3), a delete with no time of its own (read as now), then
    // changes 1 minute and 5 s ago. Newest first by queue order, the third kept is the delete.
    await db.execute('UPDATE map_items SET name = ?, updated_at = ? WHERE id = ?', ['Old edit', NOW - 540_000, 'x2']);
    await db.execute('DELETE FROM map_items WHERE id = ?', ['x1']);
    await insertRows(db, 'map_items', [item('n1', M1, { name: 'New', created_at: NOW - 60_000, updated_at: NOW - 60_000 })]);
    await insertRows(db, 'map_items', [item('n2', M1, { name: 'Newest', created_at: NOW - 5_000, updated_at: NOW - 5_000 })]);

    const page = await firstValueFrom(observeHistory(db, M1, opts({ limit: 3 })));

    expect(page.more).toBe(true);
    expect(texts(page.rows)).toEqual([
      'You deleted an item [waiting]',
      'You added Newest [waiting]',
      'BRAVO added S1',
      'BRAVO added S2',
      'You added New [waiting]',
    ]);
  });

  it('a malformed synced row does not break the history', async () => {
    const db = await syncedFile();
    await serverEvents(db, [
      { id: '1', occurred_at: NOW - 5000, subject_id: 's1', subject_name: 'Alpha', action: 'updated', changed_fields: '{"name":1}', new_values: '[1]' },
      { id: '2', occurred_at: NOW - 4000, subject_id: 's2', subject_name: 'Bravo', action: 'updated', changed_fields: '"geometry"', new_values: '"x"' },
    ]);
    const history = await firstValueFrom(observeHistory(db, M1, opts()));
    expect(texts(history.rows)).toEqual(['BRAVO changed Bravo', 'BRAVO changed Alpha']);
  });

  it('entries older than 30 days are left out', async () => {
    const db = await syncedFile();
    const old = NOW - HISTORY_DAYS * DAY - 1000;
    const recent = NOW - (HISTORY_DAYS - 1) * DAY;
    await serverEvents(db, [
      { id: '1', occurred_at: old, subject_id: 's1', subject_name: 'OldServer' },
      { id: '2', occurred_at: recent, subject_id: 's2', subject_name: 'NewServer' },
    ]);
    await insertRows(db, 'activity_log', [
      deviceEntry('d1', { occurred_at: old, subject_name: 'OldDevice' }),
      deviceEntry('d2', { occurred_at: recent, subject_name: 'NewDevice' }),
    ]);
    await insertRows(db, 'map_items', [
      item('q1', M1, { name: 'OldQueue', created_at: old, updated_at: old }),
      item('q2', M1, { name: 'NewQueue', created_at: recent + 1, updated_at: recent + 1 }),
    ]);

    const history = await firstValueFrom(observeHistory(db, M1, opts()));

    expect(texts(history.rows)).toEqual(['You added NewQueue [waiting]', 'You added NewDevice', 'BRAVO added NewServer']);
  });

  it('missionOlderThanWindow is true only for a mission created more than 30 days ago', async () => {
    const db = await syncedFile(NOW - HISTORY_DAYS * DAY - 1000, NOW - (HISTORY_DAYS - 1) * DAY);
    expect((await firstValueFrom(observeHistory(db, M1, opts()))).missionOlderThanWindow).toBe(true);
    expect((await firstValueFrom(observeHistory(db, M2, opts()))).missionOlderThanWindow).toBe(false);
    expect((await firstValueFrom(observeHistory(db, 'gone', opts()))).missionOlderThanWindow).toBe(false);
  });

  it('re-emits when a synced event arrives', async () => {
    const db = await syncedFile();
    const emitted: number[] = [];
    const sub = observeHistory(db, M1, opts()).subscribe((h) => emitted.push(h.rows.length));
    await until(observeHistory(db, M1, opts()), (h) => h.rows.length === 0);
    await serverEvents(db, [{ id: '9', occurred_at: NOW - 1000, subject_id: 's9', subject_name: 'Late' }]);
    const history = await until(observeHistory(db, M1, opts()), (h) => h.rows.length === 1);
    expect(texts(history.rows)).toEqual(['BRAVO added Late']);
    await until(observeHistory(db, M1, opts()), () => emitted.includes(1));
    sub.unsubscribe();
    expect(emitted[0]).toBe(0);
  });
});

describe('member events', () => {
  it('lists members joining, leaving, being removed and changing callsign; invites and join requests stay out', async () => {
    const db = await syncedFile();
    const member = (id: string, action: string, at: number, over: Partial<ServerEvent> = {}) => ({ id, occurred_at: at, subject: 'member', subject_id: 'HAWK-2345', action, subject_name: 'HAWK', item_kind: '', ...over });
    await serverEvents(db, [
      member('1', 'joined', NOW - 6000, { actor_callsign: 'HAWK' }),
      member('2', 'callsign_changed', NOW - 5000, { actor_callsign: 'VIPER', changed_fields: '["callsign"]', new_values: '{"callsign":"VIPER"}' }),
      member('3', 'removed', NOW - 4000, { actor_callsign: 'RAVEN', subject_name: 'VIPER' }),
      member('4', 'left', NOW - 3000, { actor_callsign: 'KITE', subject_id: 'KITE-2345', subject_name: 'KITE' }),
      { id: '5', occurred_at: NOW - 2000, subject: 'invite', subject_id: 'inv-1', action: 'sent' },
      { id: '6', occurred_at: NOW - 1000, subject: 'join_request', subject_id: 'req-1', action: 'sent' },
    ]);

    const history = await until(observeHistory(db, M1, opts()), (h) => h.rows.length === 4);

    expect(texts(history.rows)).toEqual(['KITE left the mission', 'RAVEN removed VIPER', 'VIPER changed callsign from HAWK to VIPER', 'HAWK joined the mission']);
  });
});

describe('lastSyncedAt', () => {
  it('is null before a first sync, then the full sync time PowerSync keeps, in ms', async () => {
    const db = await syncedFile();
    expect(await lastSyncedAt(db)).toBeNull();
    // The core stores microseconds per priority; the full sync is the highest priority value.
    await db.execute('INSERT INTO ps_sync_state (priority, last_synced_at) VALUES (1, ?), (2147483647, ?)', [(NOW + 5000) * 1000, NOW * 1000]);
    expect(await lastSyncedAt(db)).toBe(NOW);
  });
});
