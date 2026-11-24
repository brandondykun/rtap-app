/**
 * @jest-environment node
 */
import type { AppDb } from '@/lib/db/app-db';
import { createSqlTestDb, reopenSqlTestDb } from '@/lib/db/sql-test-db';
import { SYNCED_TABLES } from '@/lib/db/sync-config';

import { clearConfirmedOriginals, copyMissions, restoreOriginals } from './first-copy';
import { emptyUploadQueue, fixtureRows, seedFixtures, switchToSynced } from './test-fixtures';

const all = (db: AppDb, table: string) => db.getAll<Record<string, unknown>>(`SELECT * FROM ${table} ORDER BY id`);
const count = async (db: AppDb, table: string) => (await db.getOptional<{ n: number }>(`SELECT COUNT(*) AS n FROM ${table}`))!.n;
const queued = (db: AppDb) => count(db, 'ps_crud');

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
});

describe('restoreOriginals', () => {
  it('brings back a refused item under a new id, with identical fields', async () => {
    const db = await switchedFile();
    await copyMissions(db);
    const original = (await db.getAll<Record<string, unknown>>('SELECT * FROM inactive_local_map_items ORDER BY id LIMIT 1'))[0];
    // The server refused it: the upload took it out of the synced table.
    await db.execute('DELETE FROM map_items WHERE id = ?', [original.id as string]);

    await restoreOriginals(db, [original.id as string]);

    const restored = await db.getAll<Record<string, unknown>>('SELECT * FROM map_items WHERE mission_id = ? AND id NOT IN (SELECT id FROM inactive_local_map_items)', [
      original.mission_id as string,
    ]);
    expect(restored).toHaveLength(1);
    expect(restored[0].id).not.toBe(original.id);
    expect({ ...restored[0], id: original.id }).toEqual(original);
  });

  it('brings back a refused mission, named (restored), with its overlays, items and links under new ids', async () => {
    const db = await switchedFile();
    await copyMissions(db);
    const { id, items, overlays, links } = richestMission();
    const name = (await db.getOptional<{ name: string }>('SELECT name FROM inactive_local_missions WHERE id = ?', [id]))!.name;

    await restoreOriginals(db, [id]);

    const restored = await db.getOptional<{ id: string; name: string }>('SELECT id, name FROM missions WHERE name = ?', [`${name} (restored)`]);
    expect(restored).not.toBeNull();
    expect(restored!.id).not.toBe(id);
    const children = async (table: string) => db.getAll<Record<string, string>>(`SELECT * FROM ${table} WHERE mission_id = ?`, [restored!.id]);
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

  it('ignores ids it has no original for', async () => {
    const db = await switchedFile();
    await copyMissions(db);
    const before = await count(db, 'map_items');
    await restoreOriginals(db, ['no-such-row']);
    expect(await count(db, 'map_items')).toBe(before);
  });
});
