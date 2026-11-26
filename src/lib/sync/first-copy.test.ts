/**
 * @jest-environment node
 */
import type { AppDb } from '@/lib/db/app-db';
import { createSqlTestDb, reopenSqlTestDb } from '@/lib/db/sql-test-db';
import { SYNCED_TABLES } from '@/lib/db/sync-config';

import { clearConfirmedOriginals, copyMissions, restoreOriginals, retryRefusedRestores, retryRestore } from './first-copy';
import { acknowledgeProblem, dismissProblem, recordProblems, RESTORE_REFUSED } from './problems';
import { emptyUploadQueue, fixtureRows, seedFixtures, switchToSynced } from './test-fixtures';

/** Rows without a synced table's write-only `_deleted` and `_metadata` columns (always null when read). */
function plain<T extends Record<string, unknown>>(rows: T[]): T[] {
  return rows.map((row) => {
    const copy: Record<string, unknown> = { ...row };
    delete copy._deleted;
    delete copy._metadata;
    return copy as T;
  });
}

const all = async (db: AppDb, table: string) => plain(await db.getAll<Record<string, unknown>>(`SELECT * FROM ${table} ORDER BY id`));
const count = async (db: AppDb, table: string) => (await db.getOptional<{ n: number }>(`SELECT COUNT(*) AS n FROM ${table}`))!.n;
const queued = (db: AppDb) => count(db, 'ps_crud');
const addProblem = (db: AppDb, rowId: string, missionId: string) =>
  db.execute('INSERT INTO sync_problems (id, table_name, mission_id, code, field, created_at) VALUES (?, ?, ?, ?, ?, ?)', [
    rowId,
    'map_items',
    missionId,
    'too_long',
    'name',
    1,
  ]);

/** A file with the fixtures written before it synced, now switched: its rows are only the local originals. */
async function switchedFile(): Promise<AppDb> {
  const db = createSqlTestDb();
  await seedFixtures(db);
  await switchToSynced(db);
  return db;
}

const MISSIONS = fixtureRows().missions;

/** A fixture mission with items, overlays and links, and how many of each it has. */
function richestMission() {
  const rows = fixtureRows();
  const counts = (id: string) => ({
    items: rows.map_items.filter((r) => r.mission_id === id).length,
    overlays: rows.overlays.filter((r) => r.mission_id === id).length,
    links: rows.map_item_overlays.filter((r) => r.mission_id === id).length,
  });
  const id = MISSIONS.map((m) => String(m.id)).sort((a, b) => counts(b).links - counts(a).links)[0];
  return { id, ...counts(id) };
}

describe('copyMissions', () => {
  it('copies every mission, with identical rows, into the synced tables; a second call copies none', async () => {
    const db = await switchedFile();

    expect(await copyMissions(db)).toBe(5);

    for (const table of SYNCED_TABLES) {
      const originals = await all(db, `inactive_local_${table}`);
      expect(originals.length).toBeGreaterThan(0);
      expect(await all(db, table)).toEqual(originals);
    }
    expect(await count(db, 'sync_copied_missions')).toBe(5);

    expect(await copyMissions(db)).toBe(0);
    for (const table of SYNCED_TABLES) expect(await count(db, table)).toBe(await count(db, `inactive_local_${table}`));
  });

  it('queues the copies for upload', async () => {
    const db = await switchedFile();
    await copyMissions(db);
    const rows = await Promise.all(SYNCED_TABLES.map((t) => count(db, t)));
    expect(await queued(db)).toBe(rows.reduce((a, b) => a + b, 0));
  });

  it('resumes after being killed: copies a mission it hadn’t recorded, once, and leaves the others', async () => {
    const db = await switchedFile();
    await copyMissions(db);
    const { id } = richestMission();
    const others = await db.getAll('SELECT * FROM map_items WHERE mission_id != ? ORDER BY id', [id]);
    // As if killed before the mission's copy committed: neither its rows nor its record are there.
    await db.writeTransaction(async (tx) => {
      await tx.execute('DELETE FROM sync_copied_missions WHERE mission_id = ?', [id]);
      await tx.execute('DELETE FROM missions WHERE id = ?', [id]);
      for (const table of ['map_items', 'overlays', 'map_item_overlays']) await tx.execute(`DELETE FROM ${table} WHERE mission_id = ?`, [id]);
    });

    expect(await copyMissions(db)).toBe(1);

    for (const table of SYNCED_TABLES) expect(await all(db, table)).toEqual(await all(db, `inactive_local_${table}`));
    expect(await db.getAll('SELECT * FROM map_items WHERE mission_id != ? ORDER BY id', [id])).toEqual(others);
  });

  it('copies on a synced file reopened before the copy ran', async () => {
    const db = await switchedFile();
    await reopenSqlTestDb(db, { synced: true });
    expect(await copyMissions(db)).toBe(5);
    expect(await count(db, 'missions')).toBe(5);
  });

  it('a mission whose copy fails is logged and skipped: the others are copied, and it is tried again next time', async () => {
    const db = await switchedFile();
    const { id } = richestMission();
    const [blocker] = await db.getAll<Record<string, unknown>>('SELECT * FROM inactive_local_map_items WHERE mission_id = ? LIMIT 1', [id]);
    // A synced row already holds one of its item's ids, so its copy can't be written.
    await db.execute('INSERT INTO map_items (id, mission_id, kind, geometry, created_at, updated_at) VALUES (?, ?, ?, ?, 1, 1)', [
      blocker.id as string,
      'elsewhere',
      'point',
      '{}',
    ]);
    const error = jest.spyOn(console, 'error').mockImplementation(() => {});

    expect(await copyMissions(db)).toBe(4);

    expect(error).toHaveBeenCalledWith('[sync] could not copy mission', id, expect.anything());
    error.mockRestore();
    expect(await db.getOptional('SELECT 1 FROM sync_copied_missions WHERE mission_id = ?', [id])).toBeNull();
    expect(await db.getOptional('SELECT 1 FROM missions WHERE id = ?', [id])).toBeNull();
    await db.execute('DELETE FROM map_items WHERE id = ?', [blocker.id as string]);
    expect(await copyMissions(db)).toBe(1);
    expect(await count(db, 'missions')).toBe(5);
  });

  it('copies the most recently opened mission first (the open one, when a mission is open)', async () => {
    const db = await switchedFile();
    const last = [...MISSIONS].map((m) => String(m.id)).sort().at(-1)!;
    const first = [...MISSIONS].map((m) => String(m.id)).sort()[0];
    const opened = (id: string, missionId: string, at: number) =>
      db.execute('INSERT INTO mission_view_state (id, mission_id, last_opened_at, updated_at) VALUES (?, ?, ?, ?)', [id, missionId, at, at]);
    await opened('v1', first, 100);
    await opened('v2', last, 200);

    await copyMissions(db);

    const order = await db.getAll<{ mission: string }>(
      "SELECT json_extract(data, '$.id') AS mission FROM ps_crud WHERE json_extract(data, '$.type') = 'synced_missions' ORDER BY ps_crud.id",
    );
    expect(order.map((r) => r.mission)).toEqual([last, first, ...[...MISSIONS].map((m) => String(m.id)).sort().slice(1, -1)]);
  });

  it('never brings back a row deleted after the copy', async () => {
    const db = await switchedFile();
    await copyMissions(db);
    const [{ id }] = await db.getAll<{ id: string }>('SELECT id FROM map_items ORDER BY id LIMIT 1');
    await db.execute('DELETE FROM map_items WHERE id = ?', [id]);

    expect(await copyMissions(db)).toBe(0);

    expect(await db.getOptional('SELECT id FROM map_items WHERE id = ?', [id])).toBeNull();
  });
});

describe('clearConfirmedOriginals', () => {
  it('keeps the originals while their copies wait to upload, and clears them once uploaded', async () => {
    const db = await switchedFile();
    await copyMissions(db);

    await clearConfirmedOriginals(db);
    for (const table of SYNCED_TABLES) expect(await count(db, `inactive_local_${table}`)).toBeGreaterThan(0);

    await emptyUploadQueue(db);
    await clearConfirmedOriginals(db);

    for (const table of SYNCED_TABLES) {
      expect(await count(db, `inactive_local_${table}`)).toBe(0);
      expect(await count(db, table)).toBeGreaterThan(0);
    }
    // Cleared missions stay recorded, so they're never copied again.
    expect(await count(db, 'sync_copied_missions')).toBe(5);
    expect(await copyMissions(db)).toBe(0);
  });

  it('keeps a mission’s originals while any of its rows has a problem; clears the other missions', async () => {
    const db = await switchedFile();
    await copyMissions(db);
    const { id } = richestMission();
    const [item] = await db.getAll<{ id: string }>('SELECT id FROM map_items WHERE mission_id = ? LIMIT 1', [id]);
    await emptyUploadQueue(db);
    await db.execute('INSERT INTO sync_problems (id, table_name, mission_id, code, field, created_at) VALUES (?, ?, ?, ?, ?, ?)', [
      item.id,
      'map_items',
      id,
      'too_long',
      'name',
      1,
    ]);

    await clearConfirmedOriginals(db);

    expect((await db.getAll<{ id: string }>('SELECT id FROM inactive_local_missions')).map((r) => r.id)).toEqual([id]);
    const kept = await db.getAll<{ mission_id: string }>('SELECT DISTINCT mission_id FROM inactive_local_map_items');
    expect(kept).toEqual([{ mission_id: id }]);
  });

  it('keeps only the missions whose rows still wait to upload', async () => {
    const db = await switchedFile();
    await copyMissions(db);
    await emptyUploadQueue(db);
    const { id } = richestMission();
    await db.execute("UPDATE overlays SET name = 'Renamed' WHERE id = (SELECT id FROM overlays WHERE mission_id = ? LIMIT 1)", [id]);

    await clearConfirmedOriginals(db);

    expect((await db.getAll<{ id: string }>('SELECT id FROM inactive_local_missions')).map((r) => r.id)).toEqual([id]);
  });
  it('keeps the originals while a restored row waits to upload, after its problem is gone', async () => {
    const db = await switchedFile();
    await copyMissions(db);
    await emptyUploadQueue(db);
    const [item] = await db.getAll<{ id: string; mission_id: string }>('SELECT id, mission_id FROM map_items ORDER BY id LIMIT 1');
    // Refused: the upload took it out and recorded the problem; the user restores it, then the problem is cleared.
    await db.execute('DELETE FROM map_items WHERE id = ?', [item.id]);
    await addProblem(db, item.id, item.mission_id);
    await emptyUploadQueue(db);
    await restoreOriginals(db, [item.id]);
    await db.execute('DELETE FROM sync_problems WHERE id = ?', [item.id]);

    await clearConfirmedOriginals(db);
    expect(await db.getOptional('SELECT id FROM inactive_local_map_items WHERE id = ?', [item.id])).not.toBeNull();

    await emptyUploadQueue(db);
    await clearConfirmedOriginals(db);
    expect(await count(db, 'inactive_local_map_items')).toBe(0);
  });

  it('a dismissed problem never clears originals a restored row still waiting to upload depends on', async () => {
    const db = await switchedFile();
    await copyMissions(db);
    await emptyUploadQueue(db);
    const [item] = await db.getAll<{ id: string; mission_id: string }>('SELECT id, mission_id FROM map_items ORDER BY id LIMIT 1');
    // Refused and restored under a new id, which waits to upload; the person dismisses the problem.
    await db.execute('DELETE FROM map_items WHERE id = ?', [item.id]);
    await addProblem(db, item.id, item.mission_id);
    await emptyUploadQueue(db);
    await restoreOriginals(db, [item.id]);
    expect(await dismissProblem(db, item.id)).toBe(true);

    await clearConfirmedOriginals(db);
    expect(await db.getOptional('SELECT id FROM inactive_local_map_items WHERE id = ?', [item.id])).not.toBeNull();
  });

  it('a problem on a restored row still waiting to upload keeps the originals; once the row uploads, it can be dismissed', async () => {
    const db = await switchedFile();
    await copyMissions(db);
    await emptyUploadQueue(db);
    const [item] = await db.getAll<{ id: string; mission_id: string }>('SELECT id, mission_id FROM map_items ORDER BY id LIMIT 1');
    await db.execute('DELETE FROM map_items WHERE id = ?', [item.id]);
    await emptyUploadQueue(db);
    const copy = (await restoreOriginals(db, [item.id])).get(item.id)!;
    await addProblem(db, copy, item.mission_id);

    // Not confirmed by the server yet: its problem keeps the originals, the only copy if it's refused.
    expect(await dismissProblem(db, copy)).toBe(false);
    await clearConfirmedOriginals(db);
    expect(await db.getOptional('SELECT id FROM inactive_local_map_items WHERE id = ?', [item.id])).not.toBeNull();

    // Uploaded clean: on the server, so its problem is like any other row's.
    await emptyUploadQueue(db);
    expect(await dismissProblem(db, copy)).toBe(true);
    await clearConfirmedOriginals(db);
    expect(await count(db, 'inactive_local_map_items')).toBe(0);
  });

  it('keeps a mission’s originals while a row of its restored copy has a problem', async () => {
    const db = await switchedFile();
    await copyMissions(db);
    const { id } = richestMission();
    await restoreOriginals(db, [id]);
    await emptyUploadQueue(db);
    const restored = (await db.getOptional<{ id: string }>("SELECT id FROM sync_restored_rows WHERE table_name = 'missions'"))!.id;
    const [child] = await db.getAll<{ id: string }>('SELECT id FROM map_items WHERE mission_id = ? LIMIT 1', [restored]);
    await addProblem(db, child.id, restored);

    await clearConfirmedOriginals(db);
    expect((await db.getAll<{ id: string }>('SELECT id FROM inactive_local_missions')).map((r) => r.id)).toEqual([id]);

    await db.execute('DELETE FROM sync_problems');
    await clearConfirmedOriginals(db);
    expect(await count(db, 'inactive_local_missions')).toBe(0);
  });
});

describe('restoreOriginals', () => {
  it('brings back a refused item under a new id, with identical fields', async () => {
    const db = await switchedFile();
    await copyMissions(db);
    const original = (await db.getAll<Record<string, unknown>>('SELECT * FROM inactive_local_map_items ORDER BY id LIMIT 1'))[0];
    // The server refused it: the upload took it out of the synced table.
    await db.execute('DELETE FROM map_items WHERE id = ?', [original.id as string]);

    await restoreOriginals(db, [original.id as string]);

    const restored = plain(
      await db.getAll<Record<string, unknown>>('SELECT * FROM map_items WHERE mission_id = ? AND id NOT IN (SELECT id FROM inactive_local_map_items)', [
        original.mission_id as string,
      ]),
    );
    expect(restored).toHaveLength(1);
    expect(restored[0].id).not.toBe(original.id);
    expect({ ...restored[0], id: original.id }).toEqual(original);
  });

  it('brings back a refused mission, keeping its name, with its overlays, items and links under new ids', async () => {
    const db = await switchedFile();
    await copyMissions(db);
    const { id, items, overlays, links } = richestMission();
    const name = (await db.getOptional<{ name: string }>('SELECT name FROM inactive_local_missions WHERE id = ?', [id]))!.name;

    await restoreOriginals(db, [id]);

    const restored = await db.getOptional<{ id: string; name: string }>('SELECT id, name FROM missions WHERE id = (SELECT id FROM sync_restored_rows WHERE restored_from = ?)', [id]);
    expect(restored).not.toBeNull();
    expect(restored!.id).not.toBe(id);
    // A restored mission keeps its name: the restore is invisible to the person.
    expect(restored!.name).toBe(name);
    const children = async (table: string) => plain(await db.getAll<Record<string, string>>(`SELECT * FROM ${table} WHERE mission_id = ?`, [restored!.id]));
    const newItems = await children('map_items');
    const newOverlays = await children('overlays');
    const newLinks = await children('map_item_overlays');
    expect([newItems.length, newOverlays.length, newLinks.length]).toEqual([items, overlays, links]);
    // Links point at the restored copies, not the originals.
    const itemIds = new Set(newItems.map((r) => r.id));
    const overlayIds = new Set(newOverlays.map((r) => r.id));
    for (const link of newLinks) {
      expect(itemIds.has(link.map_item_id)).toBe(true);
      expect(overlayIds.has(link.overlay_id)).toBe(true);
    }
    // Same items, new ids.
    const strip = (r: Record<string, string>) => ({ ...r, id: undefined, mission_id: undefined });
    const originals = await db.getAll<Record<string, string>>('SELECT * FROM inactive_local_map_items WHERE mission_id = ?', [id]);
    const byName = (a: Record<string, unknown>, b: Record<string, unknown>) => JSON.stringify(strip(a as never)).localeCompare(JSON.stringify(strip(b as never)));
    expect(newItems.map(strip).sort(byName)).toEqual(originals.map(strip).sort(byName));
    expect(newItems.some((r) => r.id === originals[0].id)).toBe(false);
  });

  it('restores an item and its link together: the link names the restored item', async () => {
    const db = await switchedFile();
    await copyMissions(db);
    const link = (await db.getOptional<Record<string, string>>('SELECT * FROM inactive_local_map_item_overlays ORDER BY id LIMIT 1'))!;
    await db.execute('DELETE FROM map_item_overlays WHERE id = ?', [link.id]);
    await db.execute('DELETE FROM map_items WHERE id = ?', [link.map_item_id]);

    await restoreOriginals(db, [link.id, link.map_item_id]);

    const [item] = await db.getAll<{ id: string }>('SELECT id FROM map_items WHERE id NOT IN (SELECT id FROM inactive_local_map_items)');
    const [restoredLink] = plain(
      await db.getAll<Record<string, string>>('SELECT * FROM map_item_overlays WHERE id NOT IN (SELECT id FROM inactive_local_map_item_overlays)'),
    );
    expect(restoredLink).toEqual({ ...link, id: restoredLink.id, map_item_id: item.id });
    expect(restoredLink.id).not.toBe(link.id);
  });

  it('ignores ids it has no original for', async () => {
    const db = await switchedFile();
    await copyMissions(db);
    const before = await count(db, 'map_items');
    await restoreOriginals(db, ['no-such-row']);
    expect(await count(db, 'map_items')).toBe(before);
  });
});

describe('retryRefusedRestores', () => {
  /** An item copied, refused, restored, and its restored copy refused too, by app version `v1`. */
  async function refusedTwice(acknowledged = false) {
    const db = await switchedFile();
    await copyMissions(db);
    await emptyUploadQueue(db);
    const [item] = await db.getAll<{ id: string; mission_id: string }>('SELECT id, mission_id FROM map_items ORDER BY id LIMIT 1');
    await db.execute('DELETE FROM map_items WHERE id = ?', [item.id]);
    await emptyUploadQueue(db);
    const copy = (await restoreOriginals(db, [item.id])).get(item.id)!;
    await db.execute('DELETE FROM map_items WHERE id = ?', [copy]);
    await emptyUploadQueue(db);
    await recordProblems(db, [{ rowId: copy, table: 'map_items', missionId: item.mission_id, code: RESTORE_REFUSED, field: null, detail: null, createdAt: 1, appVersion: 'v1' }]);
    if (acknowledged) await acknowledgeProblem(db, copy, 5);
    return { db, item, copy };
  }

  it('does nothing while the app is the one that recorded it', async () => {
    const { db, copy } = await refusedTwice();
    await retryRefusedRestores(db, 'v1');
    expect((await db.getAll<{ id: string }>('SELECT id FROM sync_problems')).map((r) => r.id)).toEqual([copy]);
    expect(await queued(db)).toBe(0);
  });

  it('after an update, forgets the problem and restores the row again, to upload, its originals kept meanwhile', async () => {
    const { db, item, copy } = await refusedTwice();
    await retryRefusedRestores(db, 'v2');
    expect(await count(db, 'sync_problems')).toBe(0);
    const again = await db.getAll<{ id: string; restored_from: string; acknowledged_at: number | null }>(
      'SELECT id, restored_from, acknowledged_at FROM sync_restored_rows WHERE id != ?',
      [copy],
    );
    expect(again.filter((r) => r.restored_from === item.id)).toHaveLength(1);
    expect(again[again.length - 1].acknowledged_at).toBeNull();
    expect(await queued(db)).toBe(1);
    await clearConfirmedOriginals(db);
    expect(await db.getOptional('SELECT id FROM inactive_local_map_items WHERE id = ?', [item.id])).not.toBeNull();
  });

  it('a retried row the person acknowledged stays acknowledged if it is refused again', async () => {
    const { db, item } = await refusedTwice(true);
    await retryRefusedRestores(db, 'v2');
    const row = await db.getOptional<{ acknowledged_at: number | null }>('SELECT acknowledged_at FROM sync_restored_rows WHERE restored_from = ? ORDER BY restored_at DESC LIMIT 1', [item.id]);
    expect(row?.acknowledged_at).toBe(5);
  });
});

describe('retryRestore', () => {
  /** An item copied, refused, restored, and its restored copy refused too. */
  async function refusedTwice() {
    const db = await switchedFile();
    await copyMissions(db);
    await emptyUploadQueue(db);
    const [item] = await db.getAll<{ id: string; mission_id: string }>('SELECT id, mission_id FROM map_items ORDER BY id LIMIT 1');
    await db.execute('DELETE FROM map_items WHERE id = ?', [item.id]);
    await emptyUploadQueue(db);
    const copy = (await restoreOriginals(db, [item.id])).get(item.id)!;
    await db.execute('DELETE FROM map_items WHERE id = ?', [copy]);
    await emptyUploadQueue(db);
    await recordProblems(db, [
      { rowId: copy, table: 'map_items', missionId: item.mission_id, code: RESTORE_REFUSED, field: null, detail: 'Refused.', createdAt: 1, appVersion: 'v1' },
    ]);
    return { db, item, copy };
  }

  const problemRows = (db: AppDb) => db.getAll<Record<string, unknown>>('SELECT id, code, mission_id, detail, app_version FROM sync_problems ORDER BY id');

  it('Try again restores a restore_refused row: a new copy, queued to upload, its problem kept on it until it uploads', async () => {
    const { db, item, copy } = await refusedTwice();

    expect(await retryRestore(db, copy)).toBe(true);

    const again = await db.getAll<{ id: string }>('SELECT id FROM sync_restored_rows WHERE restored_from = ?', [item.id]);
    expect(again).toHaveLength(1);
    expect(again[0].id).not.toBe(copy);
    expect(await db.getOptional('SELECT id FROM map_items WHERE id = ?', [again[0].id])).not.toBeNull();
    expect(await queued(db)).toBe(1);
    // Kept on the new copy: refused again, it still shows; its upload clears it.
    expect(await problemRows(db)).toEqual([{ id: again[0].id, code: RESTORE_REFUSED, mission_id: item.mission_id, detail: 'Refused.', app_version: 'v1' }]);
    await clearConfirmedOriginals(db);
    expect(await db.getOptional('SELECT id FROM inactive_local_map_items WHERE id = ?', [item.id])).not.toBeNull();
  });

  it('Try again pressed twice makes one copy', async () => {
    const { db, item, copy } = await refusedTwice();
    expect(await retryRestore(db, copy)).toBe(true);
    const [again] = await db.getAll<{ id: string }>('SELECT id FROM sync_restored_rows WHERE restored_from = ?', [item.id]);

    // The old row, or the new copy still waiting to upload.
    expect(await retryRestore(db, copy)).toBe(false);
    expect(await retryRestore(db, again.id)).toBe(false);

    expect(await db.getAll('SELECT id FROM sync_restored_rows WHERE restored_from = ?', [item.id])).toHaveLength(1);
    expect(await queued(db)).toBe(1);
  });

  it('does nothing for a row with no restore_refused problem', async () => {
    const { db, item } = await refusedTwice();
    expect(await retryRestore(db, item.id)).toBe(false);
    expect(await queued(db)).toBe(0);
  });

  it('a whole mission comes back with its rows, keeping its name', async () => {
    const db = await switchedFile();
    await copyMissions(db);
    await emptyUploadQueue(db);
    const { id, items } = richestMission();
    const name = (await db.getOptional<{ name: string }>('SELECT name FROM inactive_local_missions WHERE id = ?', [id]))!.name;
    const copy = (await restoreOriginals(db, [id])).get(id)!;
    await emptyUploadQueue(db);
    for (const table of ['map_item_overlays', 'map_items', 'overlays', 'missions'])
      await db.execute(`DELETE FROM ps_data__synced_${table} WHERE id IN (SELECT id FROM sync_restored_rows)`);
    await recordProblems(db, [{ rowId: copy, table: 'missions', missionId: id, code: RESTORE_REFUSED, field: null, detail: null, createdAt: 1 }]);

    expect(await retryRestore(db, copy)).toBe(true);

    const [mission] = await db.getAll<{ id: string; name: string }>('SELECT id, name FROM missions WHERE id IN (SELECT id FROM sync_restored_rows)');
    expect(mission.name).toBe(name);
    expect(await db.getAll('SELECT id FROM map_items WHERE mission_id = ?', [mission.id])).toHaveLength(items);
    expect((await problemRows(db)).map((p) => p.id)).toEqual([mission.id]);
  });

  it('after an update, a row being tried again (still waiting to upload) is not restored a second time', async () => {
    const { db, item, copy } = await refusedTwice();
    await retryRestore(db, copy);

    await retryRefusedRestores(db, 'v2');

    expect(await db.getAll('SELECT id FROM sync_restored_rows WHERE restored_from = ?', [item.id])).toHaveLength(1);
    expect(await queued(db)).toBe(1);
  });
});
