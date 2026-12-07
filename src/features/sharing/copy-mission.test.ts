/**
 * @jest-environment node
 */
import type { AppDb } from '@/lib/db/app-db';
import { insertRows } from '@/lib/db/insert-rows';
import { createTestDatabase } from '@/lib/db/test-database';
import { emptyUploadQueue, fixtureRows, seedFixtures } from '@/lib/sync/test-fixtures';

import { copyMadeHere, copyMission, lapseGeneration, pruneCopyIds } from './copy-mission';

type Row = Record<string, unknown>;

const USER = '8c1b2a7e-0f0e-4c55-9d1a-3b2c1d0e9f8a';
const NOW = 1_800_000_000_000;
/** A departure's token (the server's, or the leaving phone's). */
const TOKEN = '9b3f0c1e-0a51-4d7e-8f2a-5c6d7e8f9a0b';

/** Rows without a synced table's write-only `_deleted` and `_metadata` columns (always null when read). */
const plain = (rows: Row[]) =>
  rows.map(({ _deleted, _metadata, ...rest }) => {
    void _deleted;
    void _metadata;
    return rest;
  });

const missionRows = async (db: AppDb, missionId: string) => ({
  mission: plain(await db.getAll<Row>('SELECT * FROM missions WHERE id = ?', [missionId])),
  overlays: plain(await db.getAll<Row>('SELECT * FROM overlays WHERE mission_id = ? ORDER BY id', [missionId])),
  items: plain(await db.getAll<Row>('SELECT * FROM map_items WHERE mission_id = ? ORDER BY id', [missionId])),
  links: plain(await db.getAll<Row>('SELECT * FROM map_item_overlays WHERE mission_id = ? ORDER BY id', [missionId])),
});

const count = async (db: AppDb, table: string) => (await db.getOptional<{ n: number }>(`SELECT COUNT(*) AS n FROM ${table}`))!.n;

/** The fixture mission with the most overlay links. */
function richestMission() {
  const rows = fixtureRows();
  const links = (id: string) => rows.map_item_overlays.filter((r) => r.mission_id === id).length;
  const mission = rows.missions.map((m) => String(m.id)).sort((a, b) => links(b) - links(a))[0];
  return { id: mission, rows };
}

/** This device's copy of an original row (the mission's, or one of its rows) for a departure or lapse of `missionId`. */
async function copyOf(db: AppDb, missionId: string, originalId: string, token = TOKEN, purpose: 'departure' | 'lapsed' = 'departure'): Promise<string> {
  const row = await db.getOptional<{ copy_id: string }>('SELECT copy_id FROM copy_ids WHERE copy_key = ? AND original_id = ?', [`${purpose}:${token}:${missionId}`, originalId]);
  if (!row) throw new Error(`no copy of ${originalId}`);
  return row.copy_id;
}

const UUID_V4 = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;

async function seeded(options: { synced?: boolean; allShared?: boolean } = {}): Promise<AppDb> {
  const db = createTestDatabase(options);
  await seedFixtures(db);
  return db;
}

describe('lapseGeneration', () => {
  it("is the end of the subscription that ended, in ms; 'none' when none has", () => {
    expect(lapseGeneration('2026-11-20T12:00:00Z')).toBe('1795176000000');
    expect(lapseGeneration('2026-11-20T12:00:00.000000Z')).toBe('1795176000000');
    expect(lapseGeneration(null)).toBe('none');
    expect(lapseGeneration(undefined)).toBe('none');
  });
});

describe('copyMission', () => {
  it('copies the mission, overlays, items and links, links naming the copied rows, stamped by the user', async () => {
    const db = await seeded();
    const { id, rows } = richestMission();
    const original = await missionRows(db, id);
    expect(original.links.length).toBeGreaterThan(0);

    const copyMissionId = await copyMission(db, id, { purpose: 'departure', token: TOKEN, userPublicId: USER, now: NOW });

    expect(copyMissionId).toMatch(UUID_V4);
    expect(copyMissionId).toBe(await copyMadeHere(db, 'departure', id, TOKEN));
    const copy = await missionRows(db, copyMissionId);
    const name = String(rows.missions.find((m) => m.id === id)!.name);
    expect(copy.mission).toEqual([{ ...original.mission[0], id: copyMissionId, name, created_by: USER, created_at: NOW }]);

    const expectChildren = async (originals: Row[], copies: Row[], stamp: Row) => {
      const expected = await Promise.all(
        originals.map(async (r) => ({ ...r, ...stamp, id: await copyOf(db, id, String(r.id)), mission_id: copyMissionId })),
      );
      expect([...copies].sort((a, b) => String(a.id).localeCompare(String(b.id)))).toEqual(
        expected.sort((a, b) => String(a.id).localeCompare(String(b.id))),
      );
    };
    // Each copied row keeps its original's edit time: a copy never outranks a later edit in latest-edit-wins merges.
    await expectChildren(original.overlays, copy.overlays, { created_by: USER });
    await expectChildren(original.items, copy.items, { created_by: USER, updated_by: USER });
    const remappedLinks = await Promise.all(
      original.links.map(async (l) => ({
        ...l,
        map_item_id: await copyOf(db, id, String(l.map_item_id)),
        overlay_id: await copyOf(db, id, String(l.overlay_id)),
      })),
    );
    await expectChildren(remappedLinks, copy.links, {});
    const copyItemIds = new Set(copy.items.map((r) => r.id));
    const copyOverlayIds = new Set(copy.overlays.map((r) => r.id));
    for (const link of copy.links) {
      expect(copyItemIds.has(link.map_item_id)).toBe(true);
      expect(copyOverlayIds.has(link.overlay_id)).toBe(true);
    }
    // Fresh random ids for every row, none of them an original's.
    const originalIds = new Set([...original.overlays, ...original.items, ...original.links].map((r) => r.id));
    for (const row of [...copy.overlays, ...copy.items, ...copy.links]) {
      expect(String(row.id)).toMatch(UUID_V4);
      expect(originalIds.has(row.id)).toBe(false);
    }
    // The original is untouched.
    expect(await missionRows(db, id)).toEqual(original);
  });

  it("two devices' copies of the same departure each get their own ids, the mission's and every row's", async () => {
    const { id } = richestMission();
    const deviceA = await seeded({ synced: true });
    const deviceB = await seeded({ synced: true });

    const a = await copyMission(deviceA, id, { purpose: 'departure', token: TOKEN, userPublicId: USER, now: NOW });
    const b = await copyMission(deviceB, id, { purpose: 'departure', token: TOKEN, userPublicId: USER, now: NOW });

    expect(a).not.toBe(b);
    const rowsA = await missionRows(deviceA, a);
    const rowsB = await missionRows(deviceB, b);
    expect(rowsA.items.length).toBeGreaterThan(0);
    expect(rowsA.links.length).toBeGreaterThan(0);
    const idsA = new Set([...rowsA.overlays, ...rowsA.items, ...rowsA.links].map((r) => r.id));
    for (const row of [...rowsB.overlays, ...rowsB.items, ...rowsB.links]) expect(idsA.has(row.id)).toBe(false);
    // The same content, under each device's own ids.
    const content = (rows: Row[]) => rows.map(({ id: _id, mission_id: _m, map_item_id: _i, overlay_id: _o, ...rest }) => JSON.stringify(rest)).sort();
    expect(content(rowsB.items)).toEqual(content(rowsA.items));
    expect(content(rowsB.overlays)).toEqual(content(rowsA.overlays));
  });

  it('a lapse copied on two devices: each its own copy, under its own ids', async () => {
    const { id } = richestMission();
    const deviceA = await seeded({ synced: true });
    const deviceB = await seeded({ synced: true });
    const a = await copyMission(deviceA, id, { purpose: 'lapsed', token: '1795176000000', userPublicId: USER, now: NOW });
    const b = await copyMission(deviceB, id, { purpose: 'lapsed', token: '1795176000000', userPublicId: USER, now: NOW });
    expect(a).not.toBe(b);
    const itemsB = new Set((await missionRows(deviceB, b)).items.map((r) => r.id));
    for (const item of (await missionRows(deviceA, a)).items) expect(itemsB.has(item.id)).toBe(false);
  });

  it('two departures of the same mission make two different copies', async () => {
    const db = await seeded({ synced: true });
    const { id } = richestMission();
    const first = await copyMission(db, id, { purpose: 'departure', token: TOKEN, userPublicId: USER, now: NOW });
    const second = await copyMission(db, id, { purpose: 'departure', token: '2b7c9d1e-3f4a-4b5c-8d6e-7f8091a2b3c4', userPublicId: USER, now: NOW + 5000 });

    expect(second).not.toBe(first);
    const a = await missionRows(db, first);
    const b = await missionRows(db, second);
    expect(b.items.length).toBe(a.items.length);
    expect(b.items.some((r) => a.items.some((x) => x.id === r.id))).toBe(false);
  });

  it('a departure copy without a token is refused, writing nothing', async () => {
    const db = await seeded();
    const { id } = richestMission();
    const missions = await count(db, 'missions');
    await expect(copyMission(db, id, { purpose: 'departure', userPublicId: USER, now: NOW })).rejects.toThrow('token');
    expect(await count(db, 'missions')).toBe(missions);
  });

  it('a second copy of the same departure on the same device updates instead of duplicating, keeping edits made to the copy and its extra rows', async () => {
    const db = await seeded({ synced: true });
    const { id, rows } = richestMission();
    const copyMissionId = await copyMission(db, id, { purpose: 'departure', token: TOKEN, userPublicId: USER, now: NOW });
    const before = { missions: await count(db, 'missions'), items: await count(db, 'map_items'), links: await count(db, 'map_item_overlays') };

    const item = rows.map_items.find((r) => r.mission_id === id)!;
    const itemCopy = await copyOf(db, id, String(item.id));
    // The user works in the copy after it's made.
    await db.execute('UPDATE map_items SET name = ?, updated_at = ? WHERE id = ?', ['Edited in copy', NOW + 1000, itemCopy]);
    await db.execute('UPDATE missions SET name = ?, updated_at = ? WHERE id = ?', ['Renamed copy', NOW + 1000, copyMissionId]);
    // A row only the copy has (added there since): kept.
    await insertRows(db, 'map_items', [{ ...item, id: 'extra-item', mission_id: copyMissionId }]);

    const again = await copyMission(db, id, { purpose: 'departure', token: TOKEN, userPublicId: USER, now: NOW + 5000 });

    expect(again).toBe(copyMissionId);
    expect(await count(db, 'missions')).toBe(before.missions);
    expect(await count(db, 'map_items')).toBe(before.items + 1);
    expect(await count(db, 'map_item_overlays')).toBe(before.links);
    expect(await db.getOptional<Row>('SELECT name, updated_at FROM map_items WHERE id = ?', [itemCopy])).toEqual({ name: 'Edited in copy', updated_at: NOW + 1000 });
    expect(await db.getOptional<Row>('SELECT name, created_at, updated_at FROM missions WHERE id = ?', [copyMissionId])).toEqual({
      name: 'Renamed copy',
      created_at: NOW,
      updated_at: NOW + 1000,
    });
    expect(await db.getOptional('SELECT 1 FROM map_items WHERE id = ?', ['extra-item'])).not.toBeNull();
  });

  it('a newer edit to the original still reaches the copy', async () => {
    const db = await seeded({ synced: true });
    const { id, rows } = richestMission();
    await copyMission(db, id, { purpose: 'departure', token: TOKEN, userPublicId: USER, now: NOW });
    const item = rows.map_items.find((r) => r.mission_id === id)!;
    const itemCopy = await copyOf(db, id, String(item.id));
    await db.execute('UPDATE map_items SET name = ?, updated_at = ? WHERE id = ?', ['Older copy edit', NOW + 1000, itemCopy]);
    await db.execute('UPDATE map_items SET name = ?, updated_at = ? WHERE id = ?', ['Renamed', NOW + 2000, item.id]);

    await copyMission(db, id, { purpose: 'departure', token: TOKEN, userPublicId: USER, now: NOW + 5000 });

    expect(await db.getOptional<Row>('SELECT name, updated_at, updated_by FROM map_items WHERE id = ?', [itemCopy])).toEqual({
      name: 'Renamed',
      updated_at: NOW + 2000,
      updated_by: USER,
    });
  });

  it('a row deleted from the copy is not re-inserted on re-copy unless its original changed since', async () => {
    const db = await seeded({ synced: true });
    const { id, rows } = richestMission();
    const copyMissionId = await copyMission(db, id, { purpose: 'departure', token: TOKEN, userPublicId: USER, now: NOW });
    const [kept, changed] = rows.map_items.filter((r) => r.mission_id === id);
    const keptCopy = await copyOf(db, id, String(kept.id));
    const changedCopy = await copyOf(db, id, String(changed.id));
    await db.execute('DELETE FROM map_items WHERE id IN (?, ?)', [keptCopy, changedCopy]);
    await db.execute('UPDATE map_items SET notes = ?, updated_at = ? WHERE id = ?', ['changed since', NOW + 2000, changed.id]);

    await copyMission(db, id, { purpose: 'departure', token: TOKEN, userPublicId: USER, now: NOW + 5000 });

    expect(await db.getOptional('SELECT 1 FROM map_items WHERE id = ?', [keptCopy])).toBeNull();
    // Back under a fresh id (the deleted one may be a tombstone on the server, had the copy synced), recorded for next time.
    const back = await copyOf(db, id, String(changed.id));
    expect(back).not.toBe(changedCopy);
    expect(await db.getOptional('SELECT 1 FROM map_items WHERE id = ?', [changedCopy])).toBeNull();
    expect(await db.getOptional<Row>('SELECT notes, mission_id FROM map_items WHERE id = ?', [back])).toEqual({
      notes: 'changed since',
      mission_id: copyMissionId,
    });
  });

  it('a copy the user deleted is made again, whole, under fresh ids, when the same departure is copied again', async () => {
    const db = await seeded({ synced: true });
    const { id } = richestMission();
    const first = await copyMission(db, id, { purpose: 'departure', token: TOKEN, userPublicId: USER, now: NOW });
    const firstRows = await missionRows(db, first);
    for (const table of ['map_item_overlays', 'map_items', 'overlays']) await db.execute(`DELETE FROM ${table} WHERE mission_id = ?`, [first]);
    await db.execute('DELETE FROM missions WHERE id = ?', [first]);

    const again = await copyMission(db, id, { purpose: 'departure', token: TOKEN, userPublicId: USER, now: NOW + 5000 });

    expect(again).not.toBe(first);
    expect(await copyMadeHere(db, 'departure', id, TOKEN)).toBe(again);
    const againRows = await missionRows(db, again);
    expect(againRows.items).toHaveLength(firstRows.items.length);
    expect(againRows.links).toHaveLength(firstRows.links.length);
  });

  it('a manual copy is named "<name> (copy)" with fresh ids each time', async () => {
    const db = await seeded();
    const { id, rows } = richestMission();
    const name = String(rows.missions.find((m) => m.id === id)!.name);

    const first = await copyMission(db, id, { purpose: 'manual', userPublicId: USER, now: NOW });
    const second = await copyMission(db, id, { purpose: 'manual', userPublicId: USER, now: NOW });

    expect(first).not.toBe(second);
    // Nothing recorded: a manual copy is never updated.
    expect(await count(db, 'copy_ids')).toBe(0);
    const copy = await missionRows(db, first);
    expect(copy.mission[0].name).toBe(`${name} (copy)`);
    const originalIds = new Set<unknown>(rows.map_items.map((r) => r.id));
    for (const item of copy.items) expect(originalIds.has(item.id)).toBe(false);
    expect(copy.items.length).toBe(rows.map_items.filter((r) => r.mission_id === id).length);
    expect((await missionRows(db, second)).links.length).toBe(copy.links.length);
  });

  it('a lapsed copy is named "<name> (copy)", recorded by its lapse; the same lapse lands in it again, a later one gets its own', async () => {
    const db = await seeded();
    const { id, rows } = richestMission();
    const copyMissionId = await copyMission(db, id, { purpose: 'lapsed', userPublicId: USER, now: NOW, token: '1795176000000' });
    expect(copyMissionId).toBe(await copyMadeHere(db, 'lapsed', id, '1795176000000'));
    expect(await copyMission(db, id, { purpose: 'lapsed', userPublicId: USER, now: NOW + 1, token: '1795176000000' })).toBe(copyMissionId);
    expect(await copyMission(db, id, { purpose: 'lapsed', userPublicId: USER, now: NOW + 2, token: '1797000000000' })).not.toBe(copyMissionId);
    expect((await missionRows(db, copyMissionId)).mission[0].name).toBe(`${rows.missions.find((m) => m.id === id)!.name} (copy)`);
  });

  it('includes an edit still waiting to upload', async () => {
    const db = await seeded({ synced: true, allShared: true });
    await emptyUploadQueue(db);
    const { id, rows } = richestMission();
    const item = rows.map_items.find((r) => r.mission_id === id)!;
    await db.execute('UPDATE map_items SET notes = ? WHERE id = ?', ['not uploaded yet', item.id]);
    expect(await count(db, 'ps_crud')).toBe(1);

    await copyMission(db, id, { purpose: 'departure', token: TOKEN, userPublicId: USER, now: NOW });

    const copied = await db.getOptional<Row>('SELECT notes FROM map_items WHERE id = ?', [await copyOf(db, id, String(item.id))]);
    expect(copied).toEqual({ notes: 'not uploaded yet' });
  });

  it('refuses a mission that is not on the device, writing nothing', async () => {
    const db = await seeded();
    const missions = await count(db, 'missions');
    await expect(copyMission(db, 'no-such-mission', { purpose: 'manual', userPublicId: USER, now: NOW })).rejects.toThrow('no-such-mission');
    expect(await count(db, 'missions')).toBe(missions);
  });
});

describe('pruneCopyIds', () => {
  it("forgets only copies no longer on the device, every row of each", async () => {
    const db = await seeded({ synced: true });
    const { id } = richestMission();
    const kept = await copyMission(db, id, { purpose: 'departure', token: TOKEN, userPublicId: USER, now: NOW });
    const deleted = await copyMission(db, id, { purpose: 'lapsed', token: '1795176000000', userPublicId: USER, now: NOW });
    const keptRows = await count(db, 'copy_ids') / 2;
    for (const table of ['map_item_overlays', 'map_items', 'overlays']) await db.execute(`DELETE FROM ${table} WHERE mission_id = ?`, [deleted]);
    await db.execute('DELETE FROM missions WHERE id = ?', [deleted]);

    await pruneCopyIds(db);

    expect(await copyMadeHere(db, 'lapsed', id, '1795176000000')).toBeNull();
    expect(await copyMadeHere(db, 'departure', id, TOKEN)).toBe(kept);
    expect(await count(db, 'copy_ids')).toBe(keptRows);
    expect(await db.getOptional("SELECT 1 FROM copy_ids WHERE copy_key LIKE 'lapsed:%'")).toBeNull();
  });
});
