import type { AppDb, AppDbTx } from '@/lib/db/app-db';
import { insertRows, type SqlValue } from '@/lib/db/insert-rows';
import { newId } from '@/lib/db/new-id';
import { sharedColumns, Tables } from '@/lib/db/schema';
import { SYNCED_TABLES, type SyncedTable } from '@/lib/db/sync-config';

import { RESTORE_REFUSED } from './problems';

/**
 * A file's first copy into the synced tables. When a file starts syncing, its rows stay in the local-only tables
 * (`inactive_local_<name>`) and the app sees the synced ones, empty. Each mission is copied across whole, in one
 * transaction, and recorded in `sync_copied_missions`, so a copy cut short (the app killed) is redone on the next call
 * and a mission is never copied twice (a row deleted since stays deleted). The originals are deleted only once their
 * copies are confirmed uploaded; until then a refused row can be restored from them.
 */

/** Where a file's rows were kept before it synced. */
const original = (table: SyncedTable) => `inactive_local_${table}`;

/** A mission's child tables, in the order they're written (an overlay or item before the links that name it). */
const CHILDREN = [Tables.overlays, Tables.mapItems, Tables.mapItemOverlays] as const;

type Row = Record<string, SqlValue> & { id: string };

const columns = (table: SyncedTable) => sharedColumns(table).join(', ');

function copyRows(tx: AppDbTx, table: SyncedTable, where: string, missionId: string): Promise<void> {
  return tx.execute(`INSERT INTO ${table} (${columns(table)}) SELECT ${columns(table)} FROM ${original(table)} WHERE ${where}`, [missionId]);
}

/**
 * Copies every mission not copied yet from the local originals into the synced tables (queued for upload), each with
 * its overlays, items and links in one transaction. The most recently opened mission goes first: the open one, when a
 * mission is open, is back on screen soonest. A mission whose copy fails is logged and left for the next call; the
 * others are still copied. Local work only, so safe to call on every open of a synced file, signed in or not. Returns
 * how many missions it copied.
 */
export async function copyMissions(db: AppDb): Promise<number> {
  const pending = await db.getAll<{ id: string }>(
    `SELECT m.id FROM ${original(Tables.missions)} m
     LEFT JOIN (SELECT mission_id, MAX(last_opened_at) AS opened FROM ${Tables.missionViewState} GROUP BY mission_id) v ON v.mission_id = m.id
     WHERE m.id NOT IN (SELECT mission_id FROM ${Tables.syncCopiedMissions}) ORDER BY v.opened IS NULL, v.opened DESC, m.id`,
  );
  let copied = 0;
  for (const { id } of pending) {
    try {
      if (await copyMission(db, id)) copied++;
    } catch (error) {
      // Its transaction rolled back: nothing of it was copied, and the next call tries it again.
      console.error('[sync] could not copy mission', id, error);
    }
  }
  return copied;
}

/** Copies one mission and its rows in one transaction; false when another call already copied it. */
function copyMission(db: AppDb, id: string): Promise<boolean> {
  return db.writeTransaction(async (tx) => {
    // Another call may have copied it since the list was read.
    if (await tx.getOptional(`SELECT 1 FROM ${Tables.syncCopiedMissions} WHERE mission_id = ?`, [id])) return false;
    await copyRows(tx, Tables.missions, 'id = ?', id);
    for (const table of CHILDREN) await copyRows(tx, table, 'mission_id = ?', id);
    await tx.execute(`INSERT INTO ${Tables.syncCopiedMissions} (id, mission_id, copied_at) VALUES (?, ?, ?)`, [id, id, Date.now()]);
    return true;
  });
}

/**
 * The ids of every row that came from a mission's originals, as SQL with its params: the originals themselves (the
 * mission, its overlays, items and links) and any row restored from them under a new id.
 */
function originalIds(missionId: string): { sql: string; params: string[] } {
  return {
    sql: [
      `SELECT id FROM ${original(Tables.missions)} WHERE id = ?`,
      ...CHILDREN.map((t) => `SELECT id FROM ${original(t)} WHERE mission_id = ?`),
      `SELECT id FROM ${Tables.syncRestoredRows} WHERE mission_id = ?`,
    ].join(' UNION ALL '),
    params: [missionId, ...CHILDREN.map(() => missionId), missionId],
  };
}

/**
 * Deletes the originals of every copied mission whose rows are all confirmed: none of them, and none restored from
 * them, waiting to upload (`ps_crud`) or refused (`sync_problems`). The mission stays recorded as copied, so it's never
 * copied again.
 */
export async function clearConfirmedOriginals(db: AppDb): Promise<void> {
  const withOriginals = SYNCED_TABLES.map((t) => `SELECT ${t === Tables.missions ? 'id' : 'mission_id'} AS id FROM ${original(t)}`).join(' UNION ');
  const copied = await db.getAll<{ mission_id: string }>(
    `SELECT mission_id FROM ${Tables.syncCopiedMissions} WHERE mission_id IN (${withOriginals}) ORDER BY mission_id`,
  );
  for (const { mission_id: missionId } of copied) {
    await db.writeTransaction(async (tx) => {
      const ids = originalIds(missionId);
      const waiting = await tx.getOptional(`SELECT 1 FROM ps_crud WHERE json_extract(data, '$.id') IN (${ids.sql}) LIMIT 1`, ids.params);
      if (waiting) return;
      const refused = await tx.getOptional(`SELECT 1 FROM ${Tables.syncProblems} WHERE mission_id = ? OR id IN (${ids.sql}) LIMIT 1`, [
        missionId,
        ...ids.params,
      ]);
      if (refused) return;
      await tx.execute(`DELETE FROM ${original(Tables.missions)} WHERE id = ?`, [missionId]);
      for (const table of CHILDREN) await tx.execute(`DELETE FROM ${original(table)} WHERE mission_id = ?`, [missionId]);
      await tx.execute(`DELETE FROM ${Tables.syncRestoredRows} WHERE mission_id = ?`, [missionId]);
    });
  }
}

const readOriginal = (tx: AppDbTx, table: SyncedTable, where: string, value: string) =>
  tx.getAll<Row>(`SELECT ${columns(table)} FROM ${original(table)} WHERE ${where} = ? ORDER BY id`, [value]);

/**
 * Writes these original rows back into the synced tables under new ids, for rows the server refused: a mission comes
 * back whole (its overlays, items and links), keeping its name; any other row comes back on its own, with the same
 * fields. The restore is invisible to the person: only the ids change, and those are never shown. A link restored with
 * its item or overlay names the restored one. Each restored row is recorded with the mission it came from, whose
 * originals are then kept until it's uploaded. Ids with no original are skipped. Returns each restored row's new id, by
 * its original's.
 */
export async function restoreOriginals(db: AppDb, rowIds: string[]): Promise<Map<SqlValue, string>> {
  return db.writeTransaction((tx) => restoreOriginalsIn(tx, rowIds));
}

/** `restoreOriginals` inside a write transaction the caller holds. */
export async function restoreOriginalsIn(tx: AppDbTx, rowIds: string[]): Promise<Map<SqlValue, string>> {
  // Every row restored in this call, old id to new: links name the restored items and overlays.
  const newIds = new Map<SqlValue, string>();
  const renamed = (id: SqlValue) => newIds.get(id) ?? id;
  const restoredAt = Date.now();
  const restore = async (table: SyncedTable, row: Row, changes: Record<string, SqlValue>, fromMission: string): Promise<string> => {
    const id = newId();
    newIds.set(row.id, id);
    if (table === Tables.mapItemOverlays) Object.assign(changes, { map_item_id: renamed(row.map_item_id), overlay_id: renamed(row.overlay_id) });
    await insertRows(tx, table, [{ ...row, ...changes, id }]);
    await tx.execute(`INSERT INTO ${Tables.syncRestoredRows} (id, table_name, restored_from, mission_id, restored_at) VALUES (?, ?, ?, ?, ?)`, [
      id,
      table,
      row.id,
      fromMission,
      restoredAt,
    ]);
    return id;
  };

  const missions: Row[] = [];
  for (const id of rowIds) missions.push(...(await readOriginal(tx, Tables.missions, 'id', id)));
  const restoredWhole = new Set(missions.map((m) => m.id));
  for (const mission of missions) {
    const missionId = await restore(Tables.missions, mission, {}, mission.id);
    // CHILDREN order: items and overlays before the links that name them.
    for (const table of CHILDREN)
      for (const row of await readOriginal(tx, table, 'mission_id', mission.id)) await restore(table, row, { mission_id: missionId }, mission.id);
  }
  for (const table of CHILDREN) {
    for (const id of rowIds) {
      for (const row of await readOriginal(tx, table, 'id', id)) {
        // Already back with its mission.
        if (restoredWhole.has(String(row.mission_id))) continue;
        await restore(table, row, {}, String(row.mission_id));
      }
    }
  }
  return newIds;
}

/**
 * Tries each row refused even restored (`restore_refused`) once more, when the app has changed since it was refused
 * (`version`, from `appVersionKey`): an update may have fixed why. In one write, its problem is forgotten and it's
 * restored again from its originals, so it uploads as a new copy; refused again, it gets a new problem (acknowledged if
 * this one was). One whose originals are gone has nothing to restore, and its problem is just forgotten.
 */
export async function retryRefusedRestores(db: AppDb, version: string): Promise<void> {
  await db.writeTransaction(async (tx) => {
    const refused = await tx.getAll<{ id: string; restored_from: string | null; acknowledged_at: number | null }>(
      `SELECT p.id, r.restored_from, p.acknowledged_at FROM ${Tables.syncProblems} p LEFT JOIN ${Tables.syncRestoredRows} r ON r.id = p.id
       WHERE p.code = ? AND (p.app_version IS NULL OR p.app_version != ?) AND NOT ${WAITING_SQL}`,
      [RESTORE_REFUSED, version],
    );
    for (const p of refused) {
      await tx.execute(`DELETE FROM ${Tables.syncProblems} WHERE id = ?`, [p.id]);
      await tx.execute(`DELETE FROM ${Tables.syncRestoredRows} WHERE id = ?`, [p.id]);
      if (!p.restored_from) continue;
      const newIds = await restoreOriginalsIn(tx, [p.restored_from]);
      const copy = newIds.get(p.restored_from);
      if (copy && p.acknowledged_at !== null) await tx.execute(`UPDATE ${Tables.syncRestoredRows} SET acknowledged_at = ? WHERE id = ?`, [p.acknowledged_at, copy]);
    }
  });
}

/** SQL true while a problem's (aliased `p`) row is being tried again: its PUT still waits to upload. */
const WAITING_SQL = `EXISTS (SELECT 1 FROM ps_crud c WHERE json_extract(c.data, '$.id') = p.id AND json_extract(c.data, '$.op') = 'PUT')`;

/**
 * Try again on one row refused even restored (`restore_refused`), whatever the app version: it's restored again from
 * its originals under a new id, to upload right away. Its problem moves to the new copy and stays until that uploads
 * (the upload clears it), so refused again, it still shows. A row already being tried again (its copy still waiting to
 * upload), one with no such problem, or one whose originals are gone isn't restored: returns false.
 */
export async function retryRestore(db: AppDb, rowId: string): Promise<boolean> {
  return db.writeTransaction(async (tx) => {
    const p = await tx.getOptional<{ id: string; restored_from: string | null; acknowledged_at: number | null }>(
      `SELECT p.id, r.restored_from, p.acknowledged_at FROM ${Tables.syncProblems} p LEFT JOIN ${Tables.syncRestoredRows} r ON r.id = p.id
       WHERE p.id = ? AND p.code = ? AND NOT ${WAITING_SQL}`,
      [rowId, RESTORE_REFUSED],
    );
    if (!p?.restored_from) return false;
    const copy = (await restoreOriginalsIn(tx, [p.restored_from])).get(p.restored_from);
    if (!copy) return false;
    if (p.acknowledged_at !== null) await tx.execute(`UPDATE ${Tables.syncRestoredRows} SET acknowledged_at = ? WHERE id = ?`, [p.acknowledged_at, copy]);
    await tx.execute(
      `INSERT INTO ${Tables.syncProblems} (id, table_name, mission_id, code, field, detail, created_at, app_version, acknowledged_at)
       SELECT ?, table_name, mission_id, code, field, detail, created_at, app_version, acknowledged_at FROM ${Tables.syncProblems} WHERE id = ?`,
      [copy, rowId],
    );
    await tx.execute(`DELETE FROM ${Tables.syncProblems} WHERE id = ?`, [rowId]);
    await tx.execute(`DELETE FROM ${Tables.syncRestoredRows} WHERE id = ?`, [rowId]);
    return true;
  });
}
