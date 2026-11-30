/**
 * @jest-environment node
 */
import type { Subscription } from 'rxjs';

import type { AppDb } from './app-db';
import { makeSchema } from './schema';
import { createSharedViews } from './shared-views';
import { createSqlTestDb, reopenSqlTestDb, sqlTestGate, sqlTestPowerSync } from './sql-test-db';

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
  await createSharedViews((sql) => powerSync.execute(sql));
}

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

/** The switch as the app makes it: uses wait, and watches that meet the gap start again (see `switchOpenFileToSynced`). */
async function switchHeld(db: AppDb): Promise<void> {
  await sqlTestGate(db).hold(() => switchToSynced(db));
}

/** Marks missions shared, as sharing one does (its copy is recorded). */
async function share(db: AppDb, ...missionIds: string[]): Promise<void> {
  for (const id of missionIds) await db.execute('INSERT INTO sync_copied_missions (id, mission_id, copied_at) VALUES (?, ?, ?)', [id, id, 1]);
}

describe('watches open across the switch', () => {
  // PowerSync re-runs every watch the moment the schema changes, before the shared views exist: `missions` is briefly
  // missing.
  async function watchAcross(switchIt: (db: AppDb) => Promise<void>) {
    const db = createSqlTestDb();
    await db.execute('INSERT INTO missions (id, name, created_at) VALUES (?, ?, ?)', ['m1', 'Alpha', 1]);
    const seen: string[][] = [];
    const errors: unknown[] = [];
    const sub = db.watch<{ id: string }>('SELECT id FROM missions ORDER BY id', [], ['missions']).subscribe({
      next: (rows) => seen.push(rows.map((r) => r.id)),
      error: (e: unknown) => errors.push(e),
    });
    while (seen.length === 0) await sleep(5);
    await switchIt(db);
    await sleep(200);
    return { db, seen, errors, sub };
  }

  it('unheld, a watch meets the missing view (the bug the hold prevents)', async () => {
    const { errors, sub } = await watchAcross(switchToSynced);
    sub.unsubscribe();
    expect(String(errors[0])).toMatch(/no such table: missions/);
  });

  it('held, the watch keeps going without an error and still hears later writes', async () => {
    const { db, seen, errors, sub } = await watchAcross(switchHeld);
    expect(errors).toEqual([]);
    await db.execute('INSERT INTO missions (id, name, created_at) VALUES (?, ?, ?)', ['m2', 'Bravo', 1]);
    while (seen.at(-1)?.length !== 2) await sleep(5);
    sub.unsubscribe();
    expect(seen.at(-1)).toEqual(['m1', 'm2']);
  });

  it('held, a query made during the switch waits for the views', async () => {
    const db = createSqlTestDb();
    await db.execute('INSERT INTO missions (id, name, created_at) VALUES (?, ?, ?)', ['m1', 'Alpha', 1]);
    const switching = switchHeld(db);
    const read = ids(db, 'missions');
    await switching;
    expect(await read).toEqual(['m1']);
  });
});

describe('a synced file: personal missions stay local, shared ones sync', () => {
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

  it('keeps the rows written before the switch as personal missions: visible, local, nothing queued', async () => {
    const db = createSqlTestDb();
    await writeEveryTable(db, 'before');

    await switchToSynced(db);

    for (const { table } of ROWS) {
      expect(await ids(db, table)).toEqual(['before']);
      expect(await ids(db, `local_${table}`)).toEqual(['before']);
      expect(await ids(db, `synced_${table}`)).toEqual([]);
    }
    expect(await crud(db)).toEqual([]);
  });

  it('after the switch, a new mission stays personal: written locally, never queued', async () => {
    const db = createSqlTestDb();
    await switchToSynced(db);

    await db.execute('INSERT INTO missions (id, name, created_at) VALUES (?, ?, ?)', ['after', 'Bravo', 2]);

    expect(await crud(db)).toEqual([]);
    expect(await ids(db, 'missions')).toEqual(['after']);
    expect(await ids(db, 'local_missions')).toEqual(['after']);
  });

  it("a shared mission's rows are queued under their synced_ name", async () => {
    const db = createSqlTestDb({ synced: true });
    await share(db, 'x', 'm1');
    await writeEveryTable(db, 'x');
    expect((await crud(db)).map((r) => r.type).sort()).toEqual(
      ['synced_map_item_overlays', 'synced_map_items', 'synced_missions', 'synced_overlays'].sort(),
    );
    for (const { table } of ROWS) expect(await ids(db, `local_${table}`)).toEqual([]);
  });

  it('a mission sync has (one joined) is shared without being copied', async () => {
    const db = createSqlTestDb({ synced: true });
    await db.execute('INSERT INTO synced_missions (id, name) VALUES (?, ?)', ['m1', 'Joined']);
    await db.execute('INSERT INTO map_items (id, mission_id, kind, geometry) VALUES (?, ?, ?, ?)', ['i1', 'm1', 'point', '{}']);
    expect(await ids(db, 'synced_map_items')).toEqual(['i1']);
    expect(await ids(db, 'local_map_items')).toEqual([]);
  });

  it("a shared mission's local originals are hidden, and writes reach its synced copy", async () => {
    const db = createSqlTestDb({ synced: true });
    await db.execute('INSERT INTO missions (id, name) VALUES (?, ?)', ['m1', 'Original']);
    await db.execute('INSERT INTO synced_missions (id, name) VALUES (?, ?)', ['m1', 'Copy']);
    await share(db, 'm1');
    expect(await db.getAll('SELECT name FROM missions')).toEqual([{ name: 'Copy' }]);

    await db.execute('UPDATE missions SET name = ? WHERE id = ?', ['Renamed', 'm1']);

    expect(await db.getAll('SELECT name FROM local_missions')).toEqual([{ name: 'Original' }]);
    expect(await db.getAll('SELECT name FROM synced_missions')).toEqual([{ name: 'Renamed' }]);
  });

  it('a change queues only the columns it changed', async () => {
    const db = createSqlTestDb({ synced: true });
    await share(db, 'm1');
    await db.execute('INSERT INTO missions (id, name, created_at, updated_at) VALUES (?, ?, ?, ?)', ['m1', 'Alpha', 1, 1]);
    await db.execute('UPDATE missions SET updated_at = ? WHERE id = ?', [2, 'm1']);
    const patch = await db.getAll<{ data: string }>("SELECT data FROM ps_crud WHERE json_extract(data, '$.op') = 'PATCH'");
    expect(patch.map((r) => JSON.parse(r.data).data)).toEqual([{ updated_at: 2 }]);
  });

  it('changes and deletes of a personal mission stay local', async () => {
    const db = createSqlTestDb({ synced: true });
    await writeEveryTable(db, 'p');
    await db.execute('UPDATE map_items SET name = ? WHERE id = ?', ['Moved', 'p']);
    expect(await db.getAll('SELECT name FROM local_map_items')).toEqual([{ name: 'Moved' }]);
    await db.execute('DELETE FROM overlays WHERE id = ?', ['p']);
    await db.execute("UPDATE map_items SET _deleted = TRUE, _metadata = json_object('updated_at', 5) WHERE id = ?", ['p']);
    expect(await ids(db, 'local_overlays')).toEqual([]);
    expect(await ids(db, 'local_map_items')).toEqual([]);
    expect(await crud(db)).toEqual([]);
  });

  it("a shared row's delete is queued with its metadata", async () => {
    const db = createSqlTestDb({ synced: true });
    await share(db, 'm1');
    await db.execute('INSERT INTO map_items (id, mission_id, kind, geometry) VALUES (?, ?, ?, ?)', ['i1', 'm1', 'point', '{}']);
    await db.execute("UPDATE map_items SET _deleted = TRUE, _metadata = json_object('updated_at', 5) WHERE id = ?", ['i1']);
    expect(await ids(db, 'map_items')).toEqual([]);
    const deletes = await db.getAll<{ data: string }>("SELECT data FROM ps_crud WHERE json_extract(data, '$.op') = 'DELETE'");
    expect(deletes.map((r) => JSON.parse(r.data))).toMatchObject([{ id: 'i1', metadata: '{"updated_at":5}' }]);
  });

  it('reopening a synced file keeps both the personal and the shared rows', async () => {
    const db = createSqlTestDb();
    await writeEveryTable(db, 'before');
    await switchToSynced(db);
    await share(db, 'after');
    await db.execute('INSERT INTO missions (id, name) VALUES (?, ?)', ['after', 'Shared']);

    await reopenSqlTestDb(db, { synced: true });

    expect(await ids(db, 'missions')).toEqual(['after', 'before']);
    expect(await ids(db, 'synced_missions')).toEqual(['after']);
    expect(await crud(db)).toHaveLength(1);
  });

  it('a synced file opened with the local schema (switched, but not yet marked) loses nothing', async () => {
    const db = createSqlTestDb();
    await writeEveryTable(db, 'before');
    await switchToSynced(db);
    await share(db, 'after');
    await db.execute('INSERT INTO missions (id, name) VALUES (?, ?)', ['after', 'Shared']);

    await reopenSqlTestDb(db, { synced: false });
    expect(await ids(db, 'missions')).toEqual(['before']);
    expect(await ids(db, 'inactive_synced_missions')).toEqual(['after']);

    await reopenSqlTestDb(db, { synced: true });
    expect(await ids(db, 'missions')).toEqual(['after', 'before']);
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

  it('a watch on the plain name re-runs for personal and shared writes, and when a mission is shared', async () => {
    const db = createSqlTestDb();
    await switchToSynced(db);
    const seen: { id: string; name: string }[][] = [];
    subs.push(db.watch<{ id: string; name: string }>('SELECT id, name FROM missions ORDER BY id', [], ['missions']).subscribe((rows) => seen.push(rows)));
    const step = (label: string, check: () => boolean) =>
      waitUntil(check, 1000).catch(() => {
        throw new Error(`${label}: ${JSON.stringify(seen)}`);
      });
    await step('first', () => seen.length >= 1);

    await db.execute('INSERT INTO missions (id, name) VALUES (?, ?)', ['a', 'Personal']);
    await step('personal', () => seen.at(-1)?.length === 1);
    await db.execute('INSERT INTO synced_missions (id, name) VALUES (?, ?)', ['b', 'Joined']);
    await step('joined', () => seen.at(-1)?.length === 2);
    await db.execute('INSERT INTO synced_missions (id, name) VALUES (?, ?)', ['a', 'Shared copy']);
    await share(db, 'a');
    await step('shared', () => seen.at(-1)?.[0]?.name === 'Shared copy');
    expect(seen.at(-1)).toEqual([
      { id: 'a', name: 'Shared copy' },
      { id: 'b', name: 'Joined' },
    ]);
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
