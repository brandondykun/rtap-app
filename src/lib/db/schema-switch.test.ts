/**
 * @jest-environment node
 */
import type { Subscription } from 'rxjs';

import type { AppDb } from './app-db';
import { makeSchema } from './schema';
import { createSqlTestDb, reopenSqlTestDb, sqlTestPowerSync } from './sql-test-db';

// One row per table that becomes synced, with a column that tells the copies apart.
const ROWS: { table: string; sql: string; params: (id: string) => (string | number)[] }[] = [
  { table: 'missions', sql: 'INSERT INTO missions (id, name, created_at) VALUES (?, ?, ?)', params: (id) => [id, 'Alpha', 1] },
  {
    table: 'map_items',
    sql: 'INSERT INTO map_items (id, mission_id, kind, geometry, name) VALUES (?, ?, ?, ?, ?)',
    params: (id) => [id, 'm1', 'point', '{}', 'Item'],
  },
  { table: 'overlays', sql: 'INSERT INTO overlays (id, mission_id, name, sort_order) VALUES (?, ?, ?, ?)', params: (id) => [id, 'm1', 'Phase 1', 0] },
  {
    table: 'map_item_overlays',
    sql: 'INSERT INTO map_item_overlays (id, mission_id, map_item_id, overlay_id) VALUES (?, ?, ?, ?)',
    params: (id) => [id, 'm1', 'i1', 'o1'],
  },
];

async function writeEveryTable(db: AppDb, id: string): Promise<void> {
  for (const row of ROWS) await db.execute(row.sql, row.params(id));
}

const ids = async (db: AppDb, table: string) => (await db.getAll<{ id: string }>(`SELECT id FROM ${table} ORDER BY id`)).map((r) => r.id);

const crud = (db: AppDb) =>
  db.getAll<{ type: string; op: string; id: string }>(
    "SELECT json_extract(data, '$.type') AS type, json_extract(data, '$.op') AS op, json_extract(data, '$.id') AS id FROM ps_crud ORDER BY id",
  );

async function switchToSynced(db: AppDb): Promise<void> {
  const powerSync = sqlTestPowerSync(db);
  // updateSchema doesn't wait for the database to finish opening, as queries do.
  await powerSync.waitForReady();
  await powerSync.updateSchema(makeSchema(true));
}

describe('switching a file to the synced tables', () => {
  let subs: Subscription[];
  beforeEach(() => {
    subs = [];
  });
  afterEach(() => subs.forEach((s) => s.unsubscribe()));

  it('writes before the switch stay local: nothing queued for upload', async () => {
    const db = createSqlTestDb();
    await writeEveryTable(db, 'before');
    for (const { table } of ROWS) expect(await ids(db, table)).toEqual(['before']);
    expect(await crud(db)).toEqual([]);
  });

  it('keeps the rows written before the switch, under inactive_local_<name>, and starts the synced tables empty', async () => {
    const db = createSqlTestDb();
    await writeEveryTable(db, 'before');

    await switchToSynced(db);

    for (const { table } of ROWS) {
      expect(await ids(db, `inactive_local_${table}`)).toEqual(['before']);
      expect(await ids(db, table)).toEqual([]);
    }
    expect(await crud(db)).toEqual([]);
  });

  it('after the switch, a write under the plain name is queued for upload as synced_<name>', async () => {
    const db = createSqlTestDb();
    await switchToSynced(db);

    await db.execute('INSERT INTO missions (id, name, created_at) VALUES (?, ?, ?)', ['after', 'Bravo', 2]);

    expect(await crud(db)).toEqual([{ type: 'synced_missions', op: 'PUT', id: 'after' }]);
    expect(await ids(db, 'missions')).toEqual(['after']);
    expect(await ids(db, 'inactive_local_missions')).toEqual([]);
  });

  it('queues every synced table under its synced_ name', async () => {
    const db = createSqlTestDb({ synced: true });
    await writeEveryTable(db, 'x');
    expect((await crud(db)).map((r) => r.type).sort()).toEqual(
      ['synced_map_item_overlays', 'synced_map_items', 'synced_missions', 'synced_overlays'].sort(),
    );
  });

  it('reopening a synced file keeps both the local originals and the synced rows', async () => {
    const db = createSqlTestDb();
    await writeEveryTable(db, 'before');
    await switchToSynced(db);
    await writeEveryTable(db, 'after');

    await reopenSqlTestDb(db, { synced: true });

    for (const { table } of ROWS) {
      expect(await ids(db, `inactive_local_${table}`)).toEqual(['before']);
      expect(await ids(db, table)).toEqual(['after']);
    }
    expect(await crud(db)).toHaveLength(ROWS.length);
  });

  it('a synced file opened with the local schema (switched, but not yet marked) loses nothing', async () => {
    const db = createSqlTestDb();
    await writeEveryTable(db, 'before');
    await switchToSynced(db);
    await writeEveryTable(db, 'after');

    await reopenSqlTestDb(db, { synced: false });
    for (const { table } of ROWS) {
      expect(await ids(db, table)).toEqual(['before']);
      expect(await ids(db, `inactive_synced_${table}`)).toEqual(['after']);
    }

    await reopenSqlTestDb(db, { synced: true });
    for (const { table } of ROWS) {
      expect(await ids(db, `inactive_local_${table}`)).toEqual(['before']);
      expect(await ids(db, table)).toEqual(['after']);
    }
  });

  it('an unsynced file reopened unsynced keeps its rows', async () => {
    const db = createSqlTestDb();
    await writeEveryTable(db, 'before');
    await reopenSqlTestDb(db, { synced: false });
    for (const { table } of ROWS) expect(await ids(db, table)).toEqual(['before']);
  });

  it('leaves view state where it was', async () => {
    const db = createSqlTestDb();
    await db.execute('INSERT INTO item_view_state (id, map_item_id, hidden) VALUES (?, ?, ?)', ['v1', 'i1', 1]);
    await switchToSynced(db);
    expect(await ids(db, 'item_view_state')).toEqual(['v1']);
    expect(await crud(db)).toEqual([]);
  });

  it('a watch on the plain name still re-runs after the switch', async () => {
    const db = createSqlTestDb();
    await switchToSynced(db);
    const seen: { id: string }[][] = [];
    subs.push(db.watch<{ id: string }>('SELECT id FROM missions', [], ['missions']).subscribe((rows) => seen.push(rows)));
    await waitUntil(() => seen.length === 1);

    await db.execute('INSERT INTO missions (id, name) VALUES (?, ?)', ['after', 'Bravo']);

    await waitUntil(() => seen.length === 2);
    expect(seen[1]).toEqual([{ id: 'after' }]);
  });
});

describe('history tables', () => {
  const localOnlyViews = (synced: boolean) => {
    const schema = makeSchema(synced);
    return Object.fromEntries(
      schema.tables.filter((t) => t.localOnly).map((t) => [t.name, t.viewName]),
    );
  };

  it('existing local-only keys are unchanged', () => {
    const before = {
      item_view_state: 'item_view_state',
      mission_view_state: 'mission_view_state',
      overlay_view_state: 'overlay_view_state',
      sync_problems: 'sync_problems',
      sync_copied_missions: 'sync_copied_missions',
      sync_restored_rows: 'sync_restored_rows',
      missions: 'missions',
      map_items: 'map_items',
      overlays: 'overlays',
      map_item_overlays: 'map_item_overlays',
    };
    const after = localOnlyViews(false);
    for (const [key, view] of Object.entries(before)) expect(after[key]).toBe(view);
    expect(after.activity_log).toBe('activity_log');
  });

  it('mission_events reads the same in both schemas', async () => {
    for (const synced of [false, true]) {
      const db = createSqlTestDb({ synced });
      expect(await db.getAll('SELECT id FROM mission_events')).toEqual([]);
      const view = makeSchema(synced).tables.find((t) => t.name === 'synced_mission_events');
      expect(view?.viewName).toBe('mission_events');
    }
  });
});

async function waitUntil(check: () => boolean, timeoutMs = 5000): Promise<void> {
  const start = Date.now();
  while (!check()) {
    if (Date.now() - start > timeoutMs) throw new Error('waitUntil timed out');
    await new Promise((resolve) => setTimeout(resolve, 5));
  }
}
