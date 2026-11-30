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
  /** The app that recorded it (`appVersionKey`), for a `restore_refused` one; null otherwise. */
  appVersion?: string | null;
  /** When the person acknowledged it (Got it), for a `restore_refused` one; null while it's listed. */
  acknowledgedAt?: number | null;
};

/**
 * The code of a row restored from a file's originals and refused again: it isn't restored again by itself until the app
 * is updated (`retryRefusedRestores`), or the person taps Try again (`retryRestore`, which moves the problem to the new
 * copy until it uploads), so its originals (hidden, on this phone) are the only copy. Its problem keeps them: a later
 * problem for the same row never replaces it, and it is never pruned or dismissed. Only an applied upload of the row
 * (a retried copy uploaded, or the person deleted it) clears it.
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

/** Replaces one mission's problems with `problems` (a personal mission's check before it is shared). */
export async function replaceMissionProblems(db: AppDb, missionId: string, problems: SyncProblem[]): Promise<void> {
  await db.writeTransaction(async (tx) => {
    await tx.execute(`DELETE FROM ${Tables.syncProblems} WHERE mission_id = ?`, [missionId]);
    await recordProblemsIn(tx, problems);
  });
}

/** `recordProblems` inside a write transaction the caller holds. A `restore_refused` problem is never replaced. */
export async function recordProblemsIn(tx: AppDbTx, problems: SyncProblem[]): Promise<void> {
  for (const p of problems) {
    if (await tx.getOptional(`SELECT 1 FROM ${Tables.syncProblems} WHERE id = ? AND code = ?`, [p.rowId, RESTORE_REFUSED])) continue;
    await tx.execute(
      `INSERT OR REPLACE INTO ${Tables.syncProblems} (id, table_name, mission_id, code, field, detail, created_at, app_version, acknowledged_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [p.rowId, p.table, p.missionId, p.code, p.field, p.detail, p.createdAt, p.appVersion ?? null, p.acknowledgedAt ?? null],
    );
  }
}

/** Forgets the problem of one row, once it's fixed or gone. */
export async function clearProblem(db: AppDb, rowId: string): Promise<void> {
  await db.execute(`DELETE FROM ${Tables.syncProblems} WHERE id = ?`, [rowId]);
}

/** The device tables a problem can be on (`table_name`). */
const PROBLEM_TABLES = [Tables.missions, Tables.mapItems, Tables.overlays, Tables.mapItemOverlays];

/** The children of a mission, whose originals have its `mission_id`. */
const CHILD_TABLES = [Tables.overlays, Tables.mapItems, Tables.mapItemOverlays];

/**
 * SQL true for a problem (aliased `p`) that keeps originals with no other copy: a `restore_refused` one, or any problem on
 * a restored row the server hasn't confirmed yet (its PUT still waits to upload) while the mission it was restored from
 * still has originals. A restored row whose PUT uploaded clean is on the server: its lineage has ended, and a later
 * problem on it (someone deleted it) is like any other row's.
 */
export const PROTECTS_SQL = `(p.code = '${RESTORE_REFUSED}' OR EXISTS (
  SELECT 1 FROM ${Tables.syncRestoredRows} r WHERE r.id = p.id
  AND EXISTS (SELECT 1 FROM ps_crud c WHERE json_extract(c.data, '$.id') = r.id AND json_extract(c.data, '$.op') = 'PUT')
  AND (
    EXISTS (SELECT 1 FROM local_${Tables.missions} WHERE id = r.mission_id)
    ${CHILD_TABLES.map((t) => `OR EXISTS (SELECT 1 FROM local_${t} WHERE mission_id = r.mission_id)`).join('\n    ')})))`;

/**
 * Drops the problems of rows that no longer exist in the tables the app sees (deleted since, or refused and gone), so
 * they aren't listed forever. A problem that keeps the only copy (`PROTECTS_SQL`) stays.
 */
export async function pruneProblems(db: AppDb): Promise<void> {
  const visible = PROBLEM_TABLES.map((t) => `(p.table_name = '${t}' AND p.id IN (SELECT id FROM ${t}))`).join(' OR ');
  await db.execute(`DELETE FROM ${Tables.syncProblems} WHERE id IN (SELECT p.id FROM ${Tables.syncProblems} p WHERE NOT ${PROTECTS_SQL} AND NOT (${visible}))`);
}

/**
 * The person dismisses a problem (Activity's Dismiss): it's forgotten, so it no longer keeps its mission's originals
 * (those still waiting to upload stay kept). A problem that keeps the only copy (`PROTECTS_SQL`) can't be dismissed;
 * returns whether it was.
 */
export async function dismissProblem(db: AppDb, rowId: string): Promise<boolean> {
  return db.writeTransaction(async (tx) => {
    const row = await tx.getOptional<{ protects: number }>(`SELECT ${PROTECTS_SQL} AS protects FROM ${Tables.syncProblems} p WHERE p.id = ?`, [rowId]);
    if (!row || row.protects) return false;
    await tx.execute(`DELETE FROM ${Tables.syncProblems} WHERE id = ?`, [rowId]);
    return true;
  });
}

/**
 * The person has seen a `restore_refused` problem (Activity's Got it, before Try again replaced it): it's no longer
 * listed in Activity, but still keeps its originals and is still tried again after an update. Returns whether there was
 * one to acknowledge.
 */
export async function acknowledgeProblem(db: AppDb, rowId: string, now: number): Promise<boolean> {
  return db.writeTransaction(async (tx) => {
    const row = await tx.getOptional(`SELECT 1 FROM ${Tables.syncProblems} WHERE id = ? AND code = ? AND acknowledged_at IS NULL`, [rowId, RESTORE_REFUSED]);
    if (!row) return false;
    await tx.execute(`UPDATE ${Tables.syncProblems} SET acknowledged_at = ? WHERE id = ?`, [now, rowId]);
    return true;
  });
}
