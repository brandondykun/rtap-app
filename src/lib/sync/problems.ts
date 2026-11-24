import type { AppDb, AppDbTx } from '@/lib/db/app-db';
import { Tables } from '@/lib/db/schema';

/**
 * A change the server refused, or a row it would refuse, kept on the device (`sync_problems`, never synced) until the
 * person fixes it. One per row: `rowId` is the table's primary key.
 */
export type SyncProblem = {
  rowId: string;
  /** The device table name (missions, map_items, overlays, map_item_overlays). */
  table: string;
  missionId: string;
  /**
   * A pre-check's `too_long`, `invalid_json`, `missing`, `invalid_time` or `out_of_range`; the server's `row_deleted`,
   * `mission_deleted`, `linked_row_deleted` or any other code; or `restore_refused`.
   */
  code: string;
  field: string | null;
  /** The server's own message, shown for a code the app has no copy for. */
  detail: string | null;
  createdAt: number;
};

/**
 * The code of a row restored from a file's originals and refused again: it isn't restored a second time, so its
 * originals (hidden, on this phone) are the only copy. Its problem keeps them, and is never dropped or dismissed.
 */
export const RESTORE_REFUSED = 'restore_refused';

/** Records these problems; a newer problem for a row replaces the older one. */
export async function recordProblems(db: AppDb, problems: SyncProblem[]): Promise<void> {
  if (problems.length === 0) return;
  await db.writeTransaction((tx) => recordProblemsIn(tx, problems));
}

/**
 * Replaces every recorded problem with these, in one transaction. For a file that doesn't sync yet, whose only problems
 * are its last pre-check's: a row fixed since is no longer listed.
 */
export async function replaceProblems(db: AppDb, problems: SyncProblem[]): Promise<void> {
  await db.writeTransaction(async (tx) => {
    await tx.execute(`DELETE FROM ${Tables.syncProblems}`);
    await recordProblemsIn(tx, problems);
  });
}

/** `recordProblems` inside a write transaction the caller holds. */
export async function recordProblemsIn(tx: AppDbTx, problems: SyncProblem[]): Promise<void> {
  for (const p of problems) {
    await tx.execute(
      `INSERT OR REPLACE INTO ${Tables.syncProblems} (id, table_name, mission_id, code, field, detail, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)`,
      [p.rowId, p.table, p.missionId, p.code, p.field, p.detail, p.createdAt],
    );
  }
}

/** Forgets the problem of one row, once it's fixed or gone. */
export async function clearProblem(db: AppDb, rowId: string): Promise<void> {
  await db.execute(`DELETE FROM ${Tables.syncProblems} WHERE id = ?`, [rowId]);
}

/** The device tables a problem can be on (`table_name`). */
const PROBLEM_TABLES = [Tables.missions, Tables.mapItems, Tables.overlays, Tables.mapItemOverlays];

/**
 * Drops the problems of rows that no longer exist in the tables the app sees (deleted since, or refused and gone), so
 * they aren't listed forever. A `restore_refused` problem stays: it keeps the only copy, the originals.
 */
export async function pruneProblems(db: AppDb): Promise<void> {
  const visible = PROBLEM_TABLES.map((t) => `(table_name = '${t}' AND id IN (SELECT id FROM ${t}))`).join(' OR ');
  await db.execute(`DELETE FROM ${Tables.syncProblems} WHERE code != ? AND NOT (${visible})`, [RESTORE_REFUSED]);
}

/**
 * The person dismisses a problem (Activity's Dismiss): it's forgotten, so it no longer keeps its mission's originals
 * (those still waiting to upload stay kept). A `restore_refused` problem can't be dismissed; returns whether it was.
 */
export async function dismissProblem(db: AppDb, rowId: string): Promise<boolean> {
  return db.writeTransaction(async (tx) => {
    const row = await tx.getOptional<{ code: string }>(`SELECT code FROM ${Tables.syncProblems} WHERE id = ?`, [rowId]);
    if (!row || row.code === RESTORE_REFUSED) return false;
    await tx.execute(`DELETE FROM ${Tables.syncProblems} WHERE id = ?`, [rowId]);
    return true;
  });
}
