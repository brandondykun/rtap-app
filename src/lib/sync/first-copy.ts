import type { AppDb, AppDbTx } from '@/lib/db/app-db';
import { insertRows, type SqlValue } from '@/lib/db/insert-rows';
import { newId } from '@/lib/db/new-id';
import { sharedColumns, Tables } from '@/lib/db/schema';
import { SYNCED_TABLES, type SyncedTable } from '@/lib/db/sync-config';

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
 * its overlays, items and links in one transaction. Safe to call on every open of a synced file. Returns how many
 * missions it copied.
 */
export async function copyMissions(db: AppDb): Promise<number> {
  const pending = await db.getAll<{ id: string }>(
    `SELECT id FROM ${original(Tables.missions)} WHERE id NOT IN (SELECT mission_id FROM ${Tables.syncCopiedMissions}) ORDER BY id`,
  );
  let copied = 0;
  for (const { id } of pending) {
    const done = await db.writeTransaction(async (tx) => {
      // Another call may have copied it since the list was read.
      if (await tx.getOptional(`SELECT 1 FROM ${Tables.syncCopiedMissions} WHERE mission_id = ?`, [id])) return false;
      await copyRows(tx, Tables.missions, 'id = ?', id);
      for (const table of CHILDREN) await copyRows(tx, table, 'mission_id = ?', id);
      await tx.execute(`INSERT INTO ${Tables.syncCopiedMissions} (id, mission_id, copied_at) VALUES (?, ?, ?)`, [id, id, Date.now()]);
      return true;
    });
    if (done) copied++;
  }
  return copied;
}

/** The ids of a mission's original rows (the mission, its overlays, items and links), as SQL with its params. */
function originalIds(missionId: string): { sql: string; params: string[] } {
  return {
    sql: [`SELECT id FROM ${original(Tables.missions)} WHERE id = ?`, ...CHILDREN.map((t) => `SELECT id FROM ${original(t)} WHERE mission_id = ?`)].join(
      ' UNION ALL ',
    ),
    params: [missionId, ...CHILDREN.map(() => missionId)],
  };
}

/**
 * Deletes the originals of every copied mission whose rows are all confirmed: none waiting to upload (`ps_crud`) and
 * none refused (`sync_problems`). The mission stays recorded as copied, so it's never copied again.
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
    });
  }
}

const readOriginal = (tx: AppDbTx, table: SyncedTable, where: string, value: string) =>
  tx.getAll<Row>(`SELECT ${columns(table)} FROM ${original(table)} WHERE ${where} = ? ORDER BY id`, [value]);

/** Writes a mission's originals into the synced tables under new ids, named `<name> (restored)`. */
async function restoreMission(tx: AppDbTx, mission: Row): Promise<void> {
  const missionId = newId();
  await insertRows(tx, Tables.missions, [{ ...mission, id: missionId, name: `${mission.name} (restored)` }]);
  const newIds = new Map<SqlValue, string>();
  const renamed = (id: SqlValue) => newIds.get(id) ?? id;
  for (const table of CHILDREN) {
    const rows = await readOriginal(tx, table, 'mission_id', mission.id);
    const copies = rows.map((row) => {
      const id = newId();
      newIds.set(row.id, id);
      const copy: Row = { ...row, id, mission_id: missionId };
      if (table === Tables.mapItemOverlays) Object.assign(copy, { map_item_id: renamed(row.map_item_id), overlay_id: renamed(row.overlay_id) });
      return copy;
    });
    await insertRows(tx, table, copies);
  }
}

/**
 * Writes these original rows back into the synced tables under new ids, for rows the server refused: a mission comes
 * back whole (its overlays, items and links), named `<name> (restored)`; any other row comes back on its own, with the
 * same fields. Ids with no original are skipped.
 */
export async function restoreOriginals(db: AppDb, rowIds: string[]): Promise<void> {
  await db.writeTransaction(async (tx) => {
    const missions: Row[] = [];
    for (const id of rowIds) missions.push(...(await readOriginal(tx, Tables.missions, 'id', id)));
    const restoredWhole = new Set(missions.map((m) => m.id));
    for (const mission of missions) await restoreMission(tx, mission);
    for (const table of CHILDREN) {
      for (const id of rowIds) {
        for (const row of await readOriginal(tx, table, 'id', id)) {
          // Already back with its mission.
          if (restoredWhole.has(String(row.mission_id))) continue;
          await insertRows(tx, table, [{ ...row, id: newId() }]);
        }
      }
    }
  });
}
