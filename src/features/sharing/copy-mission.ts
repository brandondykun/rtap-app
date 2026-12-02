import * as Crypto from 'expo-crypto';

import type { AppDb, AppDbTx } from '@/lib/db/app-db';
import { insertRows, updateRow, type SqlValue } from '@/lib/db/insert-rows';
import { newId } from '@/lib/db/new-id';
import { allColumns, localTable, sharedColumns, Tables } from '@/lib/db/schema';
import type { SyncedTable } from '@/lib/db/sync-config';

/**
 * One copy routine for sharing: a mission (its overlays, items and links) copied into a new mission owned by the user,
 * in the open file (a synced file queues it for upload). Used by departures, Leave, "Make a copy" and lapsed edits.
 */

/** Why a copy is made. `departure` (also Leave) and `lapsed` copies have deterministic ids; `manual` ("Make a copy") random ones. */
export type CopyPurpose = 'departure' | 'lapsed' | 'manual';

export type CopyOptions = {
  purpose: CopyPurpose;
  userPublicId: string;
  now: number;
  /**
   * The departure's token (required for `departure`): each departure has its own copy. For `lapsed`, the lapse
   * (`lapseGeneration`, required): each lapse has its own copy.
   */
  token?: string;
};

/**
 * Which lapse a lapsed copy belongs to: when the account's latest ended subscription ended (`/me`'s
 * `subscription_ended_at`, the last one this phone knows), in ms, or `none` when none has ended. Every phone of the
 * account agrees on it, so they build one copy per lapse; a later lapse ends later, so its copy has fresh ids and a copy
 * the user deleted (its ids are tombstones on the server) never swallows the next lapse's edits.
 */
export function lapseGeneration(endedAt: string | null | undefined): string {
  if (!endedAt) return 'none';
  const ms = Date.parse(endedAt);
  return Number.isNaN(ms) ? endedAt : String(ms);
}

/** The UUIDv5 namespace of copy ids. Never changes: every phone of an account must derive the same ids. */
const COPY_NAMESPACE = '6f1d3c3e-5d2a-4e0b-9a51-7c1f0a9b2e64';

const uuidBytes = (uuid: string) => Uint8Array.from(uuid.replace(/-/g, '').match(/../g)!.map((h) => parseInt(h, 16)));

const formatUuid = (bytes: Uint8Array) => {
  const hex = Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20, 32)}`;
};

/**
 * The copy's id for an original row: the UUIDv5 (RFC 4122: SHA-1 of the namespace and the name, version 5) of
 * `departure:<userPublicId>:<token>:<originalId>` (the departure's token: a fresh copy per departure, so a copy deleted
 * after one departure never blocks the next) or `lapsed:<userPublicId>:<lapse>:<originalId>` (the lapse, see
 * `lapseGeneration`: one lapsed copy per mission and lapse, refreshed during it). The same on every phone, so an
 * account's phones write the same copy and their uploads merge instead of making duplicates. Throws for a departure
 * without its token, or a lapsed copy without its lapse.
 */
export async function copyId(purpose: 'departure' | 'lapsed', userPublicId: string, originalId: string, token?: string): Promise<string> {
  if (purpose === 'departure' && !token) throw new Error('A departure copy needs its departure token');
  if (purpose === 'lapsed' && !token) throw new Error('A lapsed copy needs its lapse');
  const name = new TextEncoder().encode(`${purpose}:${userPublicId}:${token}:${originalId}`);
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

/** A row's edit time: its `updated_at`, or `created_at` for a link (never edited, only made or deleted). */
const editTime = (row: Record<string, SqlValue>) => Number(row.updated_at ?? row.created_at ?? 0);

/**
 * Writes copy rows against what the copy already has (`existing`: each row's id and edit time). A row there is updated
 * only when its original was edited after it (newer edit time), so edits made to the copy are kept. A row not there is
 * inserted, unless the copy mission was made before (`firstCopiedAt`) and its original hasn't changed since: then the
 * user deleted it from the copy, and it stays deleted.
 */
async function upsertRows(tx: AppDbTx, table: SyncedTable, rows: Row[], existing: Map<string, number>, firstCopiedAt: number | null): Promise<void> {
  const missing = rows.filter((r) => !existing.has(r.id) && (firstCopiedAt === null || editTime(r) > firstCopiedAt));
  await insertRows(tx, table, missing);
  for (const row of rows.filter((r) => existing.has(r.id) && editTime(r) > existing.get(r.id)!)) {
    const fields = Object.fromEntries(Object.entries(row).filter(([column]) => !KEPT_ON_UPDATE.includes(column)));
    await updateRow(tx, table, row.id, fields);
  }
}

/**
 * Copies a mission as this phone shows it (the visible tables, so edits still waiting to upload are included) into a
 * mission owned by the user, inside a write the caller holds; returns the copy's mission id. Links name the copied
 * items and overlays. Every row is stamped with the user (`created_by`, `updated_by`) but keeps its original's
 * `updated_at`: a copy is no newer than what it copies, so in latest-edit-wins merges (on the server, and here) it never
 * replaces a later edit to the copy, e.g. one made on the account's other phone before this phone's copy uploads. A new
 * copy mission is created at `now`; its overlays, items and links keep their originals' `created_at`.
 *
 * Departure copies keep the mission's name (the original goes away); manual and lapsed copies are "<name> (copy)".
 * Departure (per departure token) and lapsed (per lapse) copies have deterministic ids (`copyId`) and upsert when the copy is already
 * there (made before on this phone, or synced from the account's other phone):
 * - a copy row is updated only when its original's `updated_at` is newer than its own (its `created_at`/`created_by`
 *   kept), so edits made to the copy stay;
 * - a copy row that's missing is inserted only when its original changed since the copy mission was made (its
 *   `created_at`); otherwise the user deleted it from the copy and it stays deleted;
 * - rows the copy has that the original no longer does are left alone.
 * Throws when the mission isn't on the phone, for a departure without its token, or a lapsed copy without its lapse.
 */
export async function copyMissionIn(tx: AppDbTx, missionId: string, opts: CopyOptions): Promise<string> {
  const { purpose, userPublicId, now, token } = opts;
  if (purpose === 'departure' && !token) throw new Error('A departure copy needs its departure token');
  if (purpose === 'lapsed' && !token) throw new Error('A lapsed copy needs its lapse');
  const [mission] = await readRows(tx, Tables.missions, 'id', missionId);
  if (!mission) throw new Error(`No mission ${missionId} to copy`);

  const idFor = (originalId: string) => (purpose === 'manual' ? Promise.resolve(newId()) : copyId(purpose, userPublicId, originalId, token));
  const copyMissionId = await idFor(missionId);
  const name = purpose === 'departure' ? mission.name : `${mission.name} (copy)`;
  const existingMission = await tx.getOptional<{ created_at: number | null; updated_at: number | null }>(
    `SELECT created_at, updated_at FROM ${Tables.missions} WHERE id = ?`,
    [copyMissionId],
  );
  await upsertRows(
    tx,
    Tables.missions,
    [{ ...mission, id: copyMissionId, name, created_by: userPublicId, created_at: now }],
    new Map(existingMission ? [[copyMissionId, editTime(existingMission)]] : []),
    null,
  );
  // When the copy was first made (on this phone or another), if it was: rows missing since then were deleted from it.
  const firstCopiedAt = existingMission ? Number(existingMission.created_at ?? 0) : null;

  // Every copied overlay and item, original id to copy's: links name the copies.
  const copies = new Map<SqlValue, string>();
  for (const table of CHILDREN) {
    const rows: Row[] = [];
    for (const row of await readRows(tx, table, 'mission_id', missionId)) {
      const copy: Row = { ...row, id: await idFor(row.id), mission_id: copyMissionId };
      if ('created_by' in row) copy.created_by = userPublicId;
      if ('updated_by' in row) copy.updated_by = userPublicId;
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
    const timeColumn = sharedColumns(table).includes('updated_at') ? 'updated_at' : 'created_at';
    // Fresh ids for a manual copy: nothing of it is there yet.
    const existing = new Map(
      purpose === 'manual'
        ? []
        : (await tx.getAll<{ id: string; t: number | null }>(`SELECT id, ${timeColumn} AS t FROM ${table} WHERE mission_id = ?`, [copyMissionId])).map(
            (r) => [r.id, Number(r.t ?? 0)] as const,
          ),
    );
    await upsertRows(tx, table, rows, existing, firstCopiedAt);
  }
  return copyMissionId;
}

/** `copyMissionIn` in a write transaction of its own: the copy lands whole or not at all. */
export function copyMission(db: AppDb, missionId: string, opts: CopyOptions): Promise<string> {
  return db.writeTransaction((tx) => copyMissionIn(tx, missionId, opts));
}

/**
 * Gives a personal mission of a synced file (its rows in the local tables) new ids, for the mission and every overlay,
 * item and link, inside a write the caller holds; returns the mission's new id. Nothing else changes: its name, times
 * and who made what stay, and so does this device's view of it (camera, hidden items and overlays, Activity) and any
 * departure that names it as its copy. Used before Sync to cloud uploads a departure copy: every device of the account
 * made that copy with the same ids (`copyId`), so uploading it under them would hide the other devices' own copies,
 * and their edits, behind the synced one. Throws when the mission isn't personal here.
 */
export async function renewIdsIn(tx: AppDbTx, missionId: string): Promise<string> {
  const local = (table: SyncedTable) => localTable(table);
  const read = (table: SyncedTable, where: string) =>
    tx.getAll<Row>(`SELECT ${allColumns(table).join(', ')} FROM ${local(table)} WHERE ${where} = ? ORDER BY id`, [missionId]);
  const [mission] = await read(Tables.missions, 'id');
  if (!mission) throw new Error(`No personal mission ${missionId} to renew`);
  const fresh = newId();
  // Every renewed row, old id to new: links name the renewed items and overlays.
  const ids = new Map<SqlValue, string>([[missionId, fresh]]);
  await insertRows(tx, local(Tables.missions), [{ ...mission, id: fresh }]);
  for (const table of CHILDREN) {
    const rows = await read(table, 'mission_id');
    const renewed = rows.map((row) => {
      const id = newId();
      ids.set(row.id, id);
      const copy: Row = { ...row, id, mission_id: fresh };
      if (table === Tables.mapItemOverlays) Object.assign(copy, { map_item_id: ids.get(row.map_item_id) ?? row.map_item_id, overlay_id: ids.get(row.overlay_id) ?? row.overlay_id });
      return copy;
    });
    await insertRows(tx, local(table), renewed);
  }
  // This device's own records of it follow the new ids.
  await tx.execute(`UPDATE ${Tables.missionViewState} SET mission_id = ? WHERE mission_id = ?`, [fresh, missionId]);
  await tx.execute(`UPDATE ${Tables.activityLog} SET mission_id = ? WHERE mission_id = ?`, [fresh, missionId]);
  await tx.execute(`UPDATE ${Tables.syncProblems} SET mission_id = ? WHERE mission_id = ?`, [fresh, missionId]);
  await tx.execute(`UPDATE ${Tables.departedMissions} SET copy_id = ? WHERE copy_id = ?`, [fresh, missionId]);
  await tx.execute(`UPDATE ${Tables.sharingNotices} SET copy_id = ? WHERE copy_id = ?`, [fresh, missionId]);
  for (const [from, to] of ids) {
    await tx.execute(`UPDATE ${Tables.itemViewState} SET map_item_id = ? WHERE map_item_id = ?`, [to, from]);
    await tx.execute(`UPDATE ${Tables.overlayViewState} SET overlay_id = ? WHERE overlay_id = ?`, [to, from]);
    await tx.execute(`UPDATE ${Tables.activityLog} SET subject_id = ? WHERE subject_id = ?`, [to, from]);
  }
  // Links first, then items and overlays, then the mission: nothing is left naming a row that's gone.
  for (const table of [...CHILDREN].reverse()) await tx.execute(`DELETE FROM ${local(table)} WHERE mission_id = ?`, [missionId]);
  await tx.execute(`DELETE FROM ${local(Tables.missions)} WHERE id = ?`, [missionId]);
  return fresh;
}
