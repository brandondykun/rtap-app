/**
 * @jest-environment node
 */
import type { AppDb } from '@/lib/db/app-db';
import { insertRows } from '@/lib/db/insert-rows';
import { createTestDatabase } from '@/lib/db/test-database';
import { emptyUploadQueue, fixtureRows, seedFixtures } from '@/lib/sync/test-fixtures';

import { copyId, copyMission, lapseGeneration, renewIdsIn } from './copy-mission';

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

async function seeded(options: { synced?: boolean; allShared?: boolean } = {}): Promise<AppDb> {
  const db = createTestDatabase(options);
  await seedFixtures(db);
  return db;
}

describe('copyId', () => {
  it('is the UUIDv5 of departure:<user>:<token>:<original>, or lapsed:<user>:<lapse>:<original>, in the copy namespace', async () => {
    // Python: uuid.uuid5(uuid.UUID('6f1d3c3e-5d2a-4e0b-9a51-7c1f0a9b2e64'), name)
    await expect(copyId('departure', 'pub-1', 'mission-1', TOKEN)).resolves.toBe('8c4b0fc1-54db-5112-a900-b71f2231afdc');
    await expect(copyId('lapsed', USER, '010237a1-56db-4a0e-ba63-546b4362464a', '1795176000000')).resolves.toBe('00b59013-6f0c-5af6-a064-0d3d1195fb4c');
    await expect(copyId('lapsed', USER, '010237a1-56db-4a0e-ba63-546b4362464a', 'none')).resolves.toBe('1252cbc2-bb2e-54bc-821e-703e091ec530');
  });

  it('a departure needs its token, a lapsed copy its lapse', async () => {
    await expect(copyId('departure', 'pub-1', 'mission-1')).rejects.toThrow('token');
    await expect(copyId('lapsed', 'pub-1', 'mission-1')).rejects.toThrow('lapse');
  });

  it("a lapse is the end of the subscription that ended, in ms (every device of the account agrees); 'none' when none has", () => {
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

    expect(copyMissionId).toBe(await copyId('departure', USER, id, TOKEN));
    const copy = await missionRows(db, copyMissionId);
    const name = String(rows.missions.find((m) => m.id === id)!.name);
    expect(copy.mission).toEqual([{ ...original.mission[0], id: copyMissionId, name, created_by: USER, created_at: NOW }]);

    const expectChildren = async (originals: Row[], copies: Row[], stamp: Row) => {
      const expected = await Promise.all(
        originals.map(async (r) => ({ ...r, ...stamp, id: await copyId('departure', USER, String(r.id), TOKEN), mission_id: copyMissionId })),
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
        map_item_id: await copyId('departure', USER, String(l.map_item_id), TOKEN),
        overlay_id: await copyId('departure', USER, String(l.overlay_id), TOKEN),
      })),
    );
    await expectChildren(remappedLinks, copy.links, {});
    const copyItemIds = new Set(copy.items.map((r) => r.id));
    const copyOverlayIds = new Set(copy.overlays.map((r) => r.id));
    for (const link of copy.links) {
      expect(copyItemIds.has(link.map_item_id)).toBe(true);
      expect(copyOverlayIds.has(link.overlay_id)).toBe(true);
    }
    // The original is untouched.
    expect(await missionRows(db, id)).toEqual(original);
  });

  it("two devices' departure copies share ids", async () => {
    const { id } = richestMission();
    const phoneA = await seeded({ synced: true });
    const phoneB = await seeded({ synced: true });

    const a = await copyMission(phoneA, id, { purpose: 'departure', token: TOKEN, userPublicId: USER, now: NOW });
    const b = await copyMission(phoneB, id, { purpose: 'departure', token: TOKEN, userPublicId: USER, now: NOW });

    expect(a).toBe(b);
    expect(await missionRows(phoneA, a)).toEqual(await missionRows(phoneB, b));
    expect((await missionRows(phoneA, a)).items.length).toBeGreaterThan(0);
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
    const itemCopy = await copyId('departure', USER, String(item.id), TOKEN);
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
    const itemCopy = await copyId('departure', USER, String(item.id), TOKEN);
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
    const keptCopy = await copyId('departure', USER, String(kept.id), TOKEN);
    const changedCopy = await copyId('departure', USER, String(changed.id), TOKEN);
    await db.execute('DELETE FROM map_items WHERE id IN (?, ?)', [keptCopy, changedCopy]);
    await db.execute('UPDATE map_items SET notes = ?, updated_at = ? WHERE id = ?', ['changed since', NOW + 2000, changed.id]);

    await copyMission(db, id, { purpose: 'departure', token: TOKEN, userPublicId: USER, now: NOW + 5000 });

    expect(await db.getOptional('SELECT 1 FROM map_items WHERE id = ?', [keptCopy])).toBeNull();
    expect(await db.getOptional<Row>('SELECT notes, mission_id FROM map_items WHERE id = ?', [changedCopy])).toEqual({
      notes: 'changed since',
      mission_id: copyMissionId,
    });
  });

  it('a manual copy is named "<name> (copy)" with fresh ids each time', async () => {
    const db = await seeded();
    const { id, rows } = richestMission();
    const name = String(rows.missions.find((m) => m.id === id)!.name);

    const first = await copyMission(db, id, { purpose: 'manual', userPublicId: USER, now: NOW });
    const second = await copyMission(db, id, { purpose: 'manual', userPublicId: USER, now: NOW });

    expect(first).not.toBe(second);
    expect(first).not.toBe(await copyId('departure', USER, id, TOKEN));
    const copy = await missionRows(db, first);
    expect(copy.mission[0].name).toBe(`${name} (copy)`);
    const originalIds = new Set<unknown>(rows.map_items.map((r) => r.id));
    for (const item of copy.items) expect(originalIds.has(item.id)).toBe(false);
    expect(copy.items.length).toBe(rows.map_items.filter((r) => r.mission_id === id).length);
    expect((await missionRows(db, second)).links.length).toBe(copy.links.length);
  });

  it('a lapsed copy is named "<name> (copy)" with its deterministic ids', async () => {
    const db = await seeded();
    const { id, rows } = richestMission();
    const copyMissionId = await copyMission(db, id, { purpose: 'lapsed', userPublicId: USER, now: NOW, token: '1795176000000' });
    expect(copyMissionId).toBe(await copyId('lapsed', USER, id, '1795176000000'));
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

    const copied = await db.getOptional<Row>('SELECT notes FROM map_items WHERE id = ?', [await copyId('departure', USER, String(item.id), TOKEN)]);
    expect(copied).toEqual({ notes: 'not uploaded yet' });
  });

  it('refuses a mission that is not on the device, writing nothing', async () => {
    const db = await seeded();
    const missions = await count(db, 'missions');
    await expect(copyMission(db, 'no-such-mission', { purpose: 'manual', userPublicId: USER, now: NOW })).rejects.toThrow('no-such-mission');
    expect(await count(db, 'missions')).toBe(missions);
  });
});

describe('renewIdsIn', () => {
  it('gives a personal mission new ids, its overlays, items and links too, with everything else as it was', async () => {
    const db = await seeded({ synced: true });
    const { id } = richestMission();
    const before = await missionRows(db, id);
    expect(before.links.length).toBeGreaterThan(0);

    const fresh = await db.writeTransaction((tx) => renewIdsIn(tx, id));
    const after = await missionRows(db, fresh);

    expect(fresh).not.toBe(id);
    expect(await missionRows(db, id)).toEqual({ mission: [], overlays: [], items: [], links: [] });
    const strip = (rows: Row[]) => rows.map(({ id: _id, mission_id: _m, map_item_id: _i, overlay_id: _o, ...rest }) => rest);
    expect(strip(after.mission)).toEqual(strip(before.mission));
    const sorted = (rows: Row[]) => strip(rows).map((r) => JSON.stringify(r)).sort();
    expect(sorted(after.overlays)).toEqual(sorted(before.overlays));
    expect(sorted(after.items)).toEqual(sorted(before.items));
    expect(after.links).toHaveLength(before.links.length);
    const oldIds = new Set([...before.overlays, ...before.items, ...before.links].map((r) => r.id));
    for (const row of [...after.overlays, ...after.items, ...after.links]) expect(oldIds.has(row.id)).toBe(false);
    // Every link names a renewed item and overlay of the mission.
    const items = new Set(after.items.map((r) => r.id));
    const overlays = new Set(after.overlays.map((r) => r.id));
    for (const link of after.links) {
      expect(items.has(link.map_item_id)).toBe(true);
      expect(overlays.has(link.overlay_id)).toBe(true);
    }
    // Still personal: nothing queued.
    expect(await count(db, 'ps_crud')).toBe(0);
  });
});
