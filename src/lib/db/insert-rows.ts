import type { AppDbTx, SqlParams } from './app-db';
import type { SyncedTable } from './sync-config';

export type SqlValue = string | number | null;

/** Rows per INSERT: 500 rows of map items' 16 columns stays well under SQLite's bound-variable limit. */
const CHUNK_ROWS = 500;

/**
 * Inserts rows (all with the same keys, which are column names written in code) as multi-row INSERTs of up to
 * 500 rows. Run it inside a transaction when the rows must land together.
 */
export async function insertRows(db: AppDbTx, table: string, rows: readonly Record<string, SqlValue>[]): Promise<void> {
  if (rows.length === 0) return;
  const columns = Object.keys(rows[0]);
  const tuple = `(${columns.map(() => '?').join(', ')})`;
  for (let start = 0; start < rows.length; start += CHUNK_ROWS) {
    const chunk = rows.slice(start, start + CHUNK_ROWS);
    await db.execute(
      `INSERT INTO ${table} (${columns.join(', ')}) VALUES ${chunk.map(() => tuple).join(', ')}`,
      chunk.flatMap((row) => columns.map((c) => row[c])),
    );
  }
}

/** Sets columns (names written in code) on the row with this id. */
export function updateRow(db: AppDbTx, table: string, id: string, fields: Record<string, SqlValue>): Promise<void> {
  const columns = Object.keys(fields);
  return db.execute(`UPDATE ${table} SET ${columns.map((c) => `${c} = ?`).join(', ')} WHERE id = ?`, [
    ...columns.map((c) => fields[c]),
    id,
  ]);
}

/**
 * Deletes a shared table's rows matching `where` (SQL written in code, with `params`). On a file that syncs, each delete
 * is queued with `at`, its edit time, as metadata: the upload sends it as the DELETE's `updated_at`, so the server logs
 * the delete when it was made rather than when it uploaded. A file that doesn't sync has plain local tables.
 */
export function deleteRows(db: AppDbTx, synced: boolean, table: SyncedTable, where: string, params: SqlParams, at: number): Promise<void> {
  if (!synced) return db.execute(`DELETE FROM ${table} WHERE ${where}`, params);
  // Cast: a driver may bind a JS number as a REAL, which json_object would write as 1700000000000.0.
  return db.execute(`UPDATE ${table} SET _deleted = TRUE, _metadata = json_object('updated_at', CAST(? AS INTEGER)) WHERE ${where}`, [
    at,
    ...params,
  ]);
}
