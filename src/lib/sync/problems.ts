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
  /** `too_long`, `invalid_json`, `row_deleted`, `mission_deleted`, `linked_row_deleted`, or any other server code. */
  code: string;
  field: string | null;
  /** The server's own message, shown for a code the app has no copy for. */
  detail: string | null;
  createdAt: number;
};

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
