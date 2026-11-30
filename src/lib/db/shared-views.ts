import type { AbstractPowerSyncDatabase } from '@powersync/common';

import type { AppDbTx } from './app-db';
import { allColumns, localTable, Tables } from './schema';
import { SYNCED_TABLE_NAMES, SYNCED_TABLES, type SyncedTable } from './sync-config';

/**
 * A synced file's plain table names (`missions`, `map_items`, ...) as views over both copies of each table:
 *
 * - the local table (`local_<name>`): personal missions, never uploaded, and the originals of a shared mission (hidden
 *   once it is shared);
 * - the synced table (`synced_<name>`): the missions the account shares or joined, uploaded and downloaded by sync.
 *
 * A mission is shared once it has been copied for sharing (`sync_copied_missions`) or sync has it. A new row goes to its
 * mission's side: the synced table when the mission is shared, else the local one. A change or delete reaches the copy
 * the view shows: the synced row when there is one, else the local row of a personal mission. A delete through the
 * synced side keeps its `_metadata` (see `deleteRows`). So the app reads and writes the plain names as it always has,
 * and only shared missions sync.
 *
 * PowerSync owns the tables and their own views; these are the app's and are made again each time a synced file opens
 * or switches, since a schema change can drop them.
 */

/** The ids of the shared missions. */
export const SHARED_IDS = `(SELECT mission_id FROM ${Tables.syncCopiedMissions} UNION SELECT id FROM ${SYNCED_TABLE_NAMES.missions})`;

/** The column naming a row's mission. */
const missionKey = (table: SyncedTable) => (table === Tables.missions ? 'id' : 'mission_id');

/**
 * Options for tests: `allShared` treats every mission as shared (every row reaches the synced tables), as a synced file
 * did before personal missions stayed local. Tests of shared behaviour use it; the app never does.
 */
export type SharedViewOptions = { allShared?: boolean };

/** The statements that (re)make one table's view and its write triggers. */
function viewSql(table: SyncedTable, { allShared = false }: SharedViewOptions): string[] {
  const columns = allColumns(table);
  const local = localTable(table);
  const synced = SYNCED_TABLE_NAMES[table];
  const key = missionKey(table);
  const list = columns.join(', ');
  const values = columns.map((c) => `NEW.${c}`).join(', ');
  const set = (target: string) => columns.filter((c) => c !== 'id').map((c) => `${c} = NEW.${c}`).concat(target === synced ? ['_deleted = NEW._deleted', '_metadata = NEW._metadata'] : []).join(', ');
  const personal = (row: 'NEW' | 'OLD') => (allShared ? '0' : `${row}.${key} NOT IN ${SHARED_IDS}`);
  const inSynced = `OLD.id IN (SELECT id FROM ${synced})`;
  return [
    `DROP VIEW IF EXISTS ${table}`,
    `CREATE VIEW ${table} AS
       SELECT ${list}, NULL AS _deleted, NULL AS _metadata FROM ${local} WHERE ${allShared ? '0' : `${key} NOT IN ${SHARED_IDS}`}
       UNION ALL
       SELECT ${list}, NULL AS _deleted, NULL AS _metadata FROM ${synced}`,
    `CREATE TRIGGER ${table}_insert INSTEAD OF INSERT ON ${table} BEGIN
       INSERT INTO ${local} (${list}) SELECT ${values} WHERE ${personal('NEW')};
       INSERT INTO ${synced} (${list}) SELECT ${values} WHERE NOT (${personal('NEW')});
     END`,
    `CREATE TRIGGER ${table}_update INSTEAD OF UPDATE ON ${table} BEGIN
       DELETE FROM ${local} WHERE id = OLD.id AND NEW._deleted AND NOT ${inSynced} AND ${personal('OLD')};
       UPDATE ${local} SET ${set(local)} WHERE id = OLD.id AND NOT coalesce(NEW._deleted, 0) AND NOT ${inSynced} AND ${personal('OLD')};
       UPDATE ${synced} SET ${set(synced)} WHERE id = OLD.id AND ${inSynced};
     END`,
    `CREATE TRIGGER ${table}_delete INSTEAD OF DELETE ON ${table} BEGIN
       DELETE FROM ${local} WHERE id = OLD.id AND NOT ${inSynced} AND ${personal('OLD')};
       DELETE FROM ${synced} WHERE id = OLD.id AND ${inSynced};
     END`,
  ];
}

/** Every statement that (re)makes the shared views of a synced file, in order. */
export const sharedViewSql = (options: SharedViewOptions = {}): string[] => SYNCED_TABLES.flatMap((table) => viewSql(table, options));

/** Makes (or makes again) a synced file's shared views. */
export async function createSharedViews(exec: (sql: string) => Promise<unknown>, options: SharedViewOptions = {}): Promise<void> {
  for (const sql of sharedViewSql(options)) await exec(sql);
}

/**
 * What every use of a file waits for: once PowerSync is ready, a synced file's shared views are made. Nothing for a
 * file that doesn't sync.
 */
export function prepareSharedViews(powerSync: AbstractPowerSyncDatabase, synced: boolean, options: SharedViewOptions = {}): Promise<void> | undefined {
  if (!synced) return undefined;
  return powerSync.waitForReady().then(() => createSharedViews((sql) => powerSync.execute(sql), options));
}

/**
 * Whether a synced file's mission is personal: it is on this phone only (in the local tables) and not shared. False for
 * a shared mission, and for one already deleted. Only for a file that syncs; in the caller's transaction.
 */
export async function isMissionPersonal(tx: AppDbTx, missionId: string): Promise<boolean> {
  const row = await tx.getOptional(`SELECT 1 FROM ${localTable(Tables.missions)} WHERE id = ? AND id NOT IN ${SHARED_IDS}`, [missionId]);
  return row !== null;
}
