import type { AppDb, AppDbTx } from '@/lib/db/app-db';
import { insertRows, updateRow, type SqlValue } from '@/lib/db/insert-rows';
import { newId } from '@/lib/db/new-id';
import { sharedColumns, Tables } from '@/lib/db/schema';
import type { SyncedTable } from '@/lib/db/sync-config';

/**
 * One copy routine for sharing: a mission (its overlays, items and links) copied into a new mission owned by the user,
 * in the open file (a synced file queues it for upload). Used by departures, Leave, "Make a copy" and lapsed edits.
 */

/**
 * Why a copy is made. `departure` (also Leave) and `lapsed` copies are kept up to date per departure or lapse (see
 * `copyMissionIn`); `manual` ("Make a copy") is new each time. Every copy gets fresh random ids.
 */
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
 * `subscription_ended_at`, the last one this device knows), in ms, or `none` when none has ended. One lapsed copy per
 * mission and lapse on each device; a later lapse ends later, so it gets a copy of its own.
 */
export function lapseGeneration(endedAt: string | null | undefined): string {
  if (!endedAt) return 'none';
  const ms = Date.parse(endedAt);
  return Number.isNaN(ms) ? endedAt : String(ms);
}

type Row = Record<string, SqlValue> & { id: string };

/** A mission's child tables, in the order they're written (an overlay or item before the links that name it). */
const CHILDREN = [Tables.overlays, Tables.mapItems, Tables.mapItemOverlays] as const;

/** Columns an update of an existing copy row leaves alone: who made it and when stay as first written. */
const KEPT_ON_UPDATE = ['id', 'created_at', 'created_by'];

/** A copy row's columns an update sets: all but those `KEPT_ON_UPDATE`. */
const updateFields = (row: Row) => Object.fromEntries(Object.entries(row).filter(([column]) => !KEPT_ON_UPDATE.includes(column)));

const readRows = (tx: AppDbTx, table: SyncedTable, where: string, value: string) =>
  tx.getAll<Row>(`SELECT ${sharedColumns(table).join(', ')} FROM ${table} WHERE ${where} = ? ORDER BY id`, [value]);

/** A row's edit time: its `updated_at`, or `created_at` for a link (never edited, only made or deleted). */
const editTime = (row: Record<string, SqlValue>) => Number(row.updated_at ?? row.created_at ?? 0);

/** Which copy a departure (its token) or lapse makes of a mission, in `copy_ids`. */
const copyKey = (purpose: 'departure' | 'lapsed', token: string, missionId: string) => `${purpose}:${token}:${missionId}`;

/**
 * The mission id of this device's copy of the mission for a departure (by its token) or a lapse (`lapseGeneration`),
 * or null when this device never made one. The copy may have been deleted since.
 */
export async function copyMadeHere(db: AppDbTx, purpose: 'departure' | 'lapsed', missionId: string, token: string): Promise<string | null> {
  const row = await db.getOptional<{ copy_id: string }>(`SELECT copy_id FROM ${Tables.copyIds} WHERE copy_key = ? AND original_id = ?`, [
    copyKey(purpose, token, missionId),
    missionId,
  ]);
  return row?.copy_id ?? null;
}

/**
 * Copies a mission as this device shows it (the visible tables, so edits still waiting to upload are included) into a
 * mission owned by the user, inside a write the caller holds; returns the copy's mission id. Links name the copied
 * items and overlays. Every row is stamped with the user (`created_by`, `updated_by`) but keeps its original's
 * `updated_at`: a copy is no newer than what it copies, so in latest-edit-wins merges it never replaces a later edit to
 * the copy. A new copy mission is created at `now`; its overlays, items and links keep their originals' `created_at`.
 *
 * Departure copies keep the mission's name (the original goes away); manual and lapsed copies are "<name> (copy)".
 * Every copy gets fresh random ids, on each device its own: a copy one device later syncs or shares never hides
 * another device's copy. A departure (per departure token) or lapsed (per lapse) copy records its ids here
 * (`copy_ids`, this device only), so the same departure or lapse copied again lands in the same copy while it's on
 * the device (one the user deleted is made again, whole, under fresh ids):
 * - a copy row is updated only when its original's `updated_at` is newer than its own (its `created_at`/`created_by`
 *   kept), so edits made to the copy stay;
 * - a copy row that's missing is inserted (under a fresh id) only when its original changed since the copy mission was
 *   made (its `created_at`); otherwise the user deleted it from the copy and it stays deleted;
 * - rows the copy has that the original no longer does are left alone.
 * Throws when the mission isn't on the device, for a departure without its token, or a lapsed copy without its lapse.
 */
export async function copyMissionIn(tx: AppDbTx, missionId: string, opts: CopyOptions): Promise<string> {
  const { purpose, userPublicId, now, token } = opts;
  if (purpose === 'departure' && !token) throw new Error('A departure copy needs its departure token');
  if (purpose === 'lapsed' && !token) throw new Error('A lapsed copy needs its lapse');
  const [mission] = await readRows(tx, Tables.missions, 'id', missionId);
  if (!mission) throw new Error(`No mission ${missionId} to copy`);

  const key = purpose === 'manual' ? null : copyKey(purpose, token!, missionId);
  // This device's copy of the same departure or lapse, made before: each original row's id to its copy's.
  const known = new Map<string, string>(
    key === null
      ? []
      : (await tx.getAll<{ original_id: string; copy_id: string }>(`SELECT original_id, copy_id FROM ${Tables.copyIds} WHERE copy_key = ?`, [key])).map(
          (r) => [r.original_id, r.copy_id] as const,
        ),
  );
  const knownMission = known.get(missionId);
  const existingMission = knownMission
    ? await tx.getOptional<{ created_at: number | null; updated_at: number | null }>(`SELECT created_at, updated_at FROM ${Tables.missions} WHERE id = ?`, [
        knownMission,
      ])
    : null;
  if (key !== null && !existingMission && known.size > 0) {
    // The user deleted the copy: it's made again, whole, under fresh ids.
    await tx.execute(`DELETE FROM ${Tables.copyIds} WHERE copy_key = ?`, [key]);
    known.clear();
  }
  // When the copy was first made, if it was: rows missing since then were deleted from it.
  const firstCopiedAt = existingMission ? Number(existingMission.created_at ?? 0) : null;
  /** Ids given to rows inserted now, original to copy, recorded for the next copy of the same departure or lapse. */
  const given = new Map<string, string>();

  const copyMissionId = existingMission ? knownMission! : newId();
  if (!existingMission) given.set(missionId, copyMissionId);
  const name = purpose === 'departure' ? mission.name : `${mission.name} (copy)`;
  const missionCopy: Row = { ...mission, id: copyMissionId, name, created_by: userPublicId, created_at: now };
  if (!existingMission) await insertRows(tx, Tables.missions, [missionCopy]);
  else if (editTime(mission) > editTime(existingMission)) await updateRow(tx, Tables.missions, copyMissionId, updateFields(missionCopy));

  // Every overlay and item the copy has (or gets now), original id to copy's: links name the copies.
  const copies = new Map<SqlValue, string>();
  for (const table of CHILDREN) {
    const timeColumn = sharedColumns(table).includes('updated_at') ? 'updated_at' : 'created_at';
    // What the copy already has: each row's id and edit time (nothing for a new copy).
    const existing = new Map(
      existingMission === null
        ? []
        : (await tx.getAll<{ id: string; t: number | null }>(`SELECT id, ${timeColumn} AS t FROM ${table} WHERE mission_id = ?`, [copyMissionId])).map(
            (r) => [r.id, Number(r.t ?? 0)] as const,
          ),
    );
    const inserts: Row[] = [];
    for (const row of await readRows(tx, table, 'mission_id', missionId)) {
      const mapped = known.get(row.id);
      const here = mapped !== undefined && existing.has(mapped);
      // Missing from the copy, and its original unchanged since the copy was made: the user deleted it there.
      if (!here && firstCopiedAt !== null && editTime(row) <= firstCopiedAt) continue;
      const copy: Row = { ...row, id: here ? mapped : newId(), mission_id: copyMissionId };
      if ('created_by' in row) copy.created_by = userPublicId;
      if ('updated_by' in row) copy.updated_by = userPublicId;
      if (table === Tables.mapItemOverlays) {
        const item = copies.get(row.map_item_id);
        const overlay = copies.get(row.overlay_id);
        // A link to an item or overlay the copy doesn't have has nothing to name.
        if (!item || !overlay) continue;
        Object.assign(copy, { map_item_id: item, overlay_id: overlay });
      } else {
        copies.set(row.id, copy.id);
      }
      if (here) {
        if (editTime(row) > existing.get(copy.id)!) await updateRow(tx, table, copy.id, updateFields(copy));
      } else {
        inserts.push(copy);
        given.set(row.id, copy.id);
      }
    }
    await insertRows(tx, table, inserts);
  }

  if (key !== null && given.size > 0) {
    // A row given a fresh id replaces any it had before (one the user deleted from the copy).
    await tx.execute(`DELETE FROM ${Tables.copyIds} WHERE copy_key = ? AND original_id IN (SELECT value FROM json_each(?))`, [key, JSON.stringify([...given.keys()])]);
    await insertRows(
      tx,
      Tables.copyIds,
      [...given].map(([original, copy]) => ({ id: newId(), copy_key: key, original_id: original, copy_id: copy })),
    );
  }
  return copyMissionId;
}

/**
 * Forgets copies no longer on the device (the user deleted them): every `copy_ids` row of a copy whose mission (its
 * key's own row: the original mission's id) is gone. Copied again, such a departure or lapse makes a new copy anyway.
 */
export const pruneCopyIds = (db: AppDbTx) =>
  db.execute(
    `DELETE FROM ${Tables.copyIds} WHERE copy_key IN (
       SELECT copy_key FROM ${Tables.copyIds}
       WHERE substr(copy_key, -length(original_id) - 1) = ':' || original_id AND copy_id NOT IN (SELECT id FROM ${Tables.missions}))`,
  );

/** `copyMissionIn` in a write transaction of its own: the copy lands whole or not at all. */
export function copyMission(db: AppDb, missionId: string, opts: CopyOptions): Promise<string> {
  return db.writeTransaction((tx) => copyMissionIn(tx, missionId, opts));
}
