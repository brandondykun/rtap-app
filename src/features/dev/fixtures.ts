import type { SqlValue } from '@/lib/db/insert-rows';
import { Tables } from '@/lib/db/schema';

/**
 * Development only: a copy of an account's missions, kept in the bundle (`fixtures/missions.json`) to reset a phone or
 * simulator to. The rows of the four synced-shape tables, as they are, except:
 * - every timestamp `x_at` is stored as `x_at_ago`, ms before the copy was made, so a reset puts them as long ago again;
 * - every author (`created_by`, `updated_by`) is `fixture`.
 * No view state (hidden items, cameras, last opened), and no thumbnails.
 */

/** One row: column name to value. */
export type FixtureRow = Record<string, SqlValue>;

/** The tables a fixture holds, by key in the fixture, and their table names. */
export const FIXTURE_TABLES = {
  missions: Tables.missions,
  mapItems: Tables.mapItems,
  overlays: Tables.overlays,
  mapItemOverlays: Tables.mapItemOverlays,
} as const;

export type FixtureTableKey = keyof typeof FIXTURE_TABLES;

/** Rows as the database holds them (absolute timestamps), per table. */
export type FixtureTables = Record<FixtureTableKey, FixtureRow[]>;

/** The file's shape: rows with `_at_ago` offsets in place of `_at` timestamps. */
export type Fixture = { version: 1 } & FixtureTables;

const KEYS = Object.keys(FIXTURE_TABLES) as FixtureTableKey[];

/** The author every fixture row carries. */
export const FIXTURE_ACTOR = 'fixture';

const AUTHOR_COLUMNS = new Set(['created_by', 'updated_by']);
const AGO = '_ago';
const isTimestamp = (column: string) => column.endsWith('_at');

export const EMPTY_FIXTURE: Fixture = { version: 1, missions: [], mapItems: [], overlays: [], mapItemOverlays: [] };

/** id first, then the rest by name: the same text whatever order the columns came in. */
function ordered(row: FixtureRow): FixtureRow {
  const keys = Object.keys(row)
    .filter((k) => k !== 'id')
    .sort();
  return Object.fromEntries(['id', ...keys].filter((k) => k in row).map((k) => [k, row[k]]));
}

const byId = (a: FixtureRow, b: FixtureRow) => String(a.id).localeCompare(String(b.id));

function rowToFixture(row: FixtureRow, now: number): FixtureRow {
  const out: FixtureRow = {};
  for (const [column, value] of Object.entries(row)) {
    if (isTimestamp(column)) out[column + AGO] = typeof value === 'number' ? now - value : null;
    else if (AUTHOR_COLUMNS.has(column)) out[column] = FIXTURE_ACTOR;
    else out[column] = value;
  }
  return ordered(out);
}

function rowFromFixture(row: FixtureRow, now: number): FixtureRow {
  const out: FixtureRow = {};
  for (const [key, value] of Object.entries(row)) {
    if (key.endsWith(`_at${AGO}`)) out[key.slice(0, -AGO.length)] = typeof value === 'number' ? now - value : null;
    else out[key] = value;
  }
  return out;
}

/** Rows read at `now` as a fixture: offsets, `fixture` authors, rows sorted by id, keys in a stable order. */
export function toFixture(rows: FixtureTables, now: number): Fixture {
  const f: Fixture = { ...EMPTY_FIXTURE };
  for (const key of KEYS) f[key] = rows[key].map((r) => rowToFixture(r, now)).sort(byId);
  return f;
}

/**
 * A fixture's rows to insert at `now` (timestamps now − offset). Every row of a table gets the same columns (null for
 * one a row lacks), as a multi-row INSERT needs.
 */
export function fromFixture(f: Fixture, now: number): FixtureTables {
  const out = {} as FixtureTables;
  for (const key of KEYS) {
    const rows = f[key].map((r) => rowFromFixture(r, now));
    const columns = [...new Set(rows.flatMap((r) => Object.keys(r)))];
    out[key] = rows.map((r) => Object.fromEntries(columns.map((c) => [c, r[c] ?? null])));
  }
  return out;
}

/** Pretty-printed, as committed to `fixtures/missions.json`. */
export function formatFixture(f: Fixture): string {
  return `${JSON.stringify(f, null, 2)}\n`;
}

const isValue = (v: unknown): v is SqlValue => v === null || typeof v === 'string' || (typeof v === 'number' && Number.isFinite(v));
const isRow = (v: unknown): v is FixtureRow =>
  typeof v === 'object' && v !== null && !Array.isArray(v) && typeof (v as FixtureRow).id === 'string' && Object.values(v).every(isValue);

/** The fixture in `data`, or null when it isn't one (wrong version, a table missing, a row without an id). */
export function parseFixture(data: unknown): Fixture | null {
  if (typeof data !== 'object' || data === null || Array.isArray(data)) return null;
  const d = data as Record<string, unknown>;
  if (d.version !== 1) return null;
  const f: Fixture = { ...EMPTY_FIXTURE };
  for (const key of KEYS) {
    const rows = d[key];
    if (!Array.isArray(rows) || !rows.every(isRow)) return null;
    f[key] = rows;
  }
  return f;
}

const plural = (n: number, word: string) => `${n} ${word}${n === 1 ? '' : 's'}`;

/** "5 missions, 42 items". */
export function fixtureSummary(f: Pick<FixtureTables, 'missions' | 'mapItems'>): string {
  return `${plural(f.missions.length, 'mission')}, ${plural(f.mapItems.length, 'item')}`;
}
