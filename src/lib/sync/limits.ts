import type { components } from '@/lib/api/schema';
import type { AppDb } from '@/lib/db/app-db';
import type { SqlValue } from '@/lib/db/insert-rows';
import { sharedColumns, Tables } from '@/lib/db/schema';

export type SyncLimits = components['schemas']['SyncLimits'];

/** The tables the server limits, in the order problems are listed. */
const CHECKED_TABLES = [Tables.missions, Tables.mapItems, Tables.overlays] as const;

export type RowProblem = {
  table: (typeof CHECKED_TABLES)[number];
  rowId: string;
  missionId: string;
  field: string;
  code: 'too_long' | 'invalid_json';
};

/** Columns that must hold JSON, per table: `true` when a null is fine. */
const JSON_COLUMNS: Partial<Record<RowProblem['table'], Record<string, boolean>>> = {
  [Tables.mapItems]: { geometry: false, style: true },
};

type Row = Record<string, SqlValue> & { id: string };

/** Length in characters (code points), as the server counts it; a string's `length` counts UTF-16 units. */
function characters(text: string, max: number): number {
  // At most `length` characters, so only a string over the limit in units needs counting.
  if (text.length <= max) return text.length;
  // Each surrogate pair is two units but one character.
  return text.length - (text.match(/[\uD800-\uDBFF][\uDC00-\uDFFF]/g)?.length ?? 0);
}

const encoder = new TextEncoder();
const bytes = (text: string) => encoder.encode(text).length;

function parses(text: SqlValue, nullable: boolean): boolean {
  if (text === null) return nullable;
  try {
    JSON.parse(String(text));
    return true;
  } catch {
    return false;
  }
}

/** The column holding the most bytes. */
function largestField(row: Row): string {
  let largest = 'id';
  let size = -1;
  for (const [column, value] of Object.entries(row)) {
    const n = value === null ? 0 : bytes(String(value));
    if (n > size) [largest, size] = [column, n];
  }
  return largest;
}

/**
 * Rows the server would refuse, found before anything is uploaded: a text column longer than `limits.fields` allows, a
 * geometry or style that isn't JSON (no style is fine), or a row bigger than one upload can carry (reported on its
 * largest field). Reads the tables the app sees, so before a file syncs, its local rows.
 */
export async function checkRows(db: AppDb, limits: SyncLimits): Promise<RowProblem[]> {
  const problems: RowProblem[] = [];
  for (const table of CHECKED_TABLES) {
    const maxLengths = limits.fields[table] ?? {};
    const jsonColumns = JSON_COLUMNS[table] ?? {};
    const rows = await db.getAll<Row>(`SELECT ${sharedColumns(table).join(', ')} FROM ${table} ORDER BY id`);
    for (const row of rows) {
      const missionId = table === Tables.missions ? row.id : String(row.mission_id);
      const found = (field: string, code: RowProblem['code']) => {
        if (!problems.some((p) => p.table === table && p.rowId === row.id && p.field === field && p.code === code))
          problems.push({ table, rowId: row.id, missionId, field, code });
      };
      for (const [field, max] of Object.entries(maxLengths)) {
        const value = row[field];
        if (typeof value === 'string' && characters(value, max) > max) found(field, 'too_long');
      }
      for (const [field, nullable] of Object.entries(jsonColumns)) if (!parses(row[field], nullable)) found(field, 'invalid_json');
      if (bytes(JSON.stringify(row)) > limits.max_upload_bytes) found(largestField(row), 'too_long');
    }
  }
  return problems;
}
