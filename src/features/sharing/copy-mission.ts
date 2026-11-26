import * as Crypto from 'expo-crypto';

import type { AppDb, AppDbTx } from '@/lib/db/app-db';
import { insertRows, updateRow, type SqlValue } from '@/lib/db/insert-rows';
import { newId } from '@/lib/db/new-id';
import { sharedColumns, Tables } from '@/lib/db/schema';
import type { SyncedTable } from '@/lib/db/sync-config';

/**
 * One copy routine for sharing: a mission (its overlays, items and links) copied into a new mission owned by the user,
 * in the open file (a synced file queues it for upload). Used by departures, Leave, "Make a copy" and lapsed edits.
 */

/** Why a copy is made. `departure` (also Leave) and `lapsed` copies have deterministic ids; `manual` ("Make a copy") random ones. */
export type CopyPurpose = 'departure' | 'lapsed' | 'manual';

export type CopyOptions = { purpose: CopyPurpose; userPublicId: string; now: number };

/** The UUIDv5 namespace of copy ids. Never changes: every phone of an account must derive the same ids. */
const COPY_NAMESPACE = '6f1d3c3e-5d2a-4e0b-9a51-7c1f0a9b2e64';

const uuidBytes = (uuid: string) => Uint8Array.from(uuid.replace(/-/g, '').match(/../g)!.map((h) => parseInt(h, 16)));

const formatUuid = (bytes: Uint8Array) => {
  const hex = Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20, 32)}`;
};

/**
 * The copy's id for an original row: the UUIDv5 (RFC 4122: SHA-1 of the namespace and the name, version 5) of
 * `<purpose>:<userPublicId>:<originalId>`. The same on every phone, so an account's phones write the same copy and their
 * uploads merge instead of making duplicates.
 */
export async function copyId(purpose: 'departure' | 'lapsed', userPublicId: string, originalId: string): Promise<string> {
  const name = new TextEncoder().encode(`${purpose}:${userPublicId}:${originalId}`);
  const data = new Uint8Array(16 + name.length);
  data.set(uuidBytes(COPY_NAMESPACE));
  data.set(name, 16);
  const bytes = new Uint8Array(await Crypto.digest(Crypto.CryptoDigestAlgorithm.SHA1, data)).slice(0, 16);
  bytes[6] = (bytes[6] & 0x0f) | 0x50;
  bytes[8] = (bytes[8] & 0x3f) | 0x80;
  return formatUuid(bytes);
}

type Row = Record<string, SqlValue> & { id: string };

/** A mission's child tables, in the order they're written (an overlay or item before the links that name it). */
const CHILDREN = [Tables.overlays, Tables.mapItems, Tables.mapItemOverlays] as const;

/** Columns an update of an existing copy row leaves alone: who made it and when stay as first written. */
const KEPT_ON_UPDATE = ['id', 'created_at', 'created_by'];

const readRows = (tx: AppDbTx, table: SyncedTable, where: string, value: string) =>
  tx.getAll<Row>(`SELECT ${sharedColumns(table).join(', ')} FROM ${table} WHERE ${where} = ? ORDER BY id`, [value]);

/** Inserts the rows not there yet and updates the ones that are (`existing`: ids already in the table). */
async function upsertRows(tx: AppDbTx, table: SyncedTable, rows: Row[], existing: Set<string>): Promise<void> {
  await insertRows(tx, table, rows.filter((r) => !existing.has(r.id)));
  for (const row of rows.filter((r) => existing.has(r.id))) {
    const fields = Object.fromEntries(Object.entries(row).filter(([column]) => !KEPT_ON_UPDATE.includes(column)));
    await updateRow(tx, table, row.id, fields);
  }
}

/**
 * Copies a mission as this phone shows it (the visible tables, so edits still waiting to upload are included) into a
 * mission owned by the user, inside a write the caller holds; returns the copy's mission id. Links name the copied
 * items and overlays. Every row is stamped with the user (`created_by`, `updated_by`) and `updated_at` = `now`, so the
 * copy wins latest-edit-wins merges. A new copy mission is created at `now`; its overlays, items and links keep their
 * originals' `created_at`, so their order stays.
 *
 * Departure copies keep the mission's name (the original goes away); manual and lapsed copies are "<name> (copy)".
 * Departure and lapsed copies have deterministic ids (`copyId`) and upsert: a copy already there (made before on this
 * phone, or synced from the account's other phone) is updated, its `created_at`/`created_by` kept. Rows the copy has
 * that the original no longer does are left alone. Throws when the mission isn't on the phone.
 */
export async function copyMissionIn(tx: AppDbTx, missionId: string, opts: CopyOptions): Promise<string> {
  const { purpose, userPublicId, now } = opts;
  const [mission] = await readRows(tx, Tables.missions, 'id', missionId);
  if (!mission) throw new Error(`No mission ${missionId} to copy`);

  const idFor = (originalId: string) => (purpose === 'manual' ? Promise.resolve(newId()) : copyId(purpose, userPublicId, originalId));
  const copyMissionId = await idFor(missionId);
  const name = purpose === 'departure' ? mission.name : `${mission.name} (copy)`;
  const existingMission = await tx.getOptional(`SELECT 1 FROM ${Tables.missions} WHERE id = ?`, [copyMissionId]);
  await upsertRows(
    tx,
    Tables.missions,
    [{ ...mission, id: copyMissionId, name, created_by: userPublicId, created_at: now, updated_at: now }],
    new Set(existingMission ? [copyMissionId] : []),
  );

  // Every copied overlay and item, original id to copy's: links name the copies.
  const copies = new Map<SqlValue, string>();
  for (const table of CHILDREN) {
    const rows: Row[] = [];
    for (const row of await readRows(tx, table, 'mission_id', missionId)) {
      const copy: Row = { ...row, id: await idFor(row.id), mission_id: copyMissionId };
      if ('created_by' in row) copy.created_by = userPublicId;
      if ('updated_by' in row) copy.updated_by = userPublicId;
      if ('updated_at' in row) copy.updated_at = now;
      if (table === Tables.mapItemOverlays) {
        const item = copies.get(row.map_item_id);
        const overlay = copies.get(row.overlay_id);
        // A link to an item or overlay outside the mission has nothing to name in the copy.
        if (!item || !overlay) continue;
        Object.assign(copy, { map_item_id: item, overlay_id: overlay });
      } else {
        copies.set(row.id, copy.id);
      }
      rows.push(copy);
    }
    // Fresh ids for a manual copy: nothing of it is there yet.
    const existing = purpose !== 'manual'
      ? new Set((await tx.getAll<{ id: string }>(`SELECT id FROM ${table} WHERE mission_id = ?`, [copyMissionId])).map((r) => r.id))
      : new Set<string>();
    await upsertRows(tx, table, rows, existing);
  }
  return copyMissionId;
}

/** `copyMissionIn` in a write transaction of its own: the copy lands whole or not at all. */
export function copyMission(db: AppDb, missionId: string, opts: CopyOptions): Promise<string> {
  return db.writeTransaction((tx) => copyMissionIn(tx, missionId, opts));
}
