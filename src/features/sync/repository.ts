import { combineLatest, distinctUntilChanged, map, of, type Observable } from 'rxjs';

import type { CategoryCounts } from '@/features/missions/repository';
import { POINT_SIDCS } from '@/features/symbology/point-types';
import { type ItemCategory, itemCategory } from '@/features/symbology/categories';
import { affiliationOf, type Affiliation } from '@/features/symbology/presets';
import type { AppDb } from '@/lib/db/app-db';
import { Tables } from '@/lib/db/schema';
import { SHARED_IDS } from '@/lib/db/shared-views';
import { deviceTable, SYNCED_TABLE_NAMES } from '@/lib/db/sync-config';
import { PROTECTS_SQL, RESTORE_REFUSED, type SyncProblem } from '@/lib/sync/problems';

/**
 * What a mission or item shows about its sync: `waiting` (changed here, not yet uploaded), `synced`, or `fixing` (the
 * server refused it, or a pre-check found it would; it stays on the device until the person fixes it).
 */
export type SyncMark = 'synced' | 'waiting' | 'fixing';

export type ActivityRow = {
  /** The row's id: an item's, an overlay's (also for an item's overlay link) or a mission's. */
  itemId: string;
  category: ItemCategory | 'overlay' | 'mission';
  name: string;
  problem: SyncProblem | null;
  /** A queued delete: what was deleted (its name and kind are gone), told by its table. Null for any other row. */
  deleted: DeletedKind | null;
  /** A problem's row is no longer on the phone (deleted since, or refused and taken off): there is nothing to open. */
  gone: boolean;
  /** A problem that keeps the only copy of its rows (see `PROTECTS_SQL`): it can't be dismissed. */
  protects: boolean;
  /** A unit's affiliation, for its icon's color (a problem's row); null for anything else. */
  affiliation?: Affiliation | null;
};

/** An item, an overlay, or an item's place in an overlay (`link`). */
export type DeletedKind = 'item' | 'overlay' | 'link';

const DELETED_KIND: Record<string, DeletedKind> = { [Tables.mapItems]: 'item', [Tables.overlays]: 'overlay', [Tables.mapItemOverlays]: 'link' };

/**
 * Sync state is read from `ps_crud` (PowerSync's upload queue, one row per queued change) and `sync_problems`.
 * Waiting and synced show only when the open file is synced (`synced`, passed by the caller, which knows the file);
 * problems show on any file, since a file's pre-check records them before it syncs. A file that isn't synced and has no
 * problems shows nothing.
 *
 * Watch behaviour (verified in repository.test.ts): PowerSync's `db.watch` re-fires on `ps_crud` changes, including
 * the deletes when an upload completes, so no SDK upload-status fallback is needed.
 *
 * A queued PATCH carries no mission_id, so it finds its mission by joining the visible tables on id. A queued DELETE
 * has no row left to join, so the synced tables track the previous mission_id (`trackPrevious`, in schema.ts) and it
 * reads `$.old.mission_id`. A deleted item or overlay waits as a row named '' (its name is gone), its `deleted` telling
 * what it was. A queued DELETE of
 * a mission needs no mark.
 */

type StateRow = {
  /** The device table name. */
  table: string;
  id: string;
  missionId: string | null;
  category: ItemCategory | 'overlay' | 'mission';
  name: string;
  deleted?: boolean;
  gone?: boolean;
  protects?: boolean;
  affiliation?: Affiliation | null;
};

type WaitingRaw = {
  type: string;
  id: string;
  op: string;
  mission_id: string | null;
  kind: string | null;
  sidc: string | null;
  name: string | null;
};

type ProblemRaw = {
  id: string;
  table_name: string;
  mission_id: string;
  code: string;
  field: string | null;
  detail: string | null;
  created_at: number;
  kind: string | null;
  sidc: string | null;
  name: string | null;
  present: number;
  protects: number;
};

// The visible row of a queued or problem row, by its device table, and its display name (an overlay link shows as its
// overlay).
const JOINS = (typeCol: string, idCol: string) => `
  LEFT JOIN missions ms ON ${typeCol} IN ('synced_missions', 'missions') AND ms.id = ${idCol}
  LEFT JOIN map_items mi ON ${typeCol} IN ('synced_map_items', 'map_items') AND mi.id = ${idCol}
  LEFT JOIN overlays ov ON ${typeCol} IN ('synced_overlays', 'overlays') AND ov.id = ${idCol}
  LEFT JOIN map_item_overlays lk ON ${typeCol} IN ('synced_map_item_overlays', 'map_item_overlays') AND lk.id = ${idCol}
  LEFT JOIN overlays lov ON lov.id = lk.overlay_id`;

/**
 * The upload queue (`ps_crud c`) with each queued row's visible row joined: `ms`, `mi`, `ov`, `lk` (and `lov`, a link's
 * overlay). Select `QUEUED_MISSION_ID` from it for the mission a queued row belongs to.
 */
export const QUEUE_FROM = `ps_crud c ${JOINS(`json_extract(c.data, '$.type')`, `json_extract(c.data, '$.id')`)}`;

/** A queued row's mission: its data's (a PUT), its old row's (a DELETE), or its visible row's (a PATCH). */
export const QUEUED_MISSION_ID = `COALESCE(json_extract(c.data, '$.data.mission_id'), json_extract(c.data, '$.old.mission_id'), mi.mission_id, ov.mission_id, lk.mission_id, ms.id)`;

const WAITING_SQL = `
  SELECT json_extract(c.data, '$.type') AS type, json_extract(c.data, '$.id') AS id, json_extract(c.data, '$.op') AS op,
    ${QUEUED_MISSION_ID} AS mission_id,
    mi.kind AS kind, mi.sidc AS sidc, COALESCE(mi.name, ov.name, lov.name, ms.name) AS name
  FROM ${QUEUE_FROM}`;

/**
 * SQL true for a problem (aliased `p`) on a row refused even restored that is being tried again (Try again, or after an
 * update): its new copy waits to upload. It's listed as waiting, not to fix; its problem stays until the upload clears
 * it, so refused again, it shows again.
 */
const RETRYING_SQL = `(p.code = '${RESTORE_REFUSED}' AND EXISTS (SELECT 1 FROM ps_crud rc WHERE json_extract(rc.data, '$.id') = p.id AND json_extract(rc.data, '$.op') = 'PUT'))`;

// Whether a problem keeps the only copy reads a synced file's originals, which a file not synced yet doesn't have.
const PROBLEMS_SQL = (synced: boolean) => `
  SELECT p.id, p.table_name, p.mission_id, p.code, p.field, p.detail, p.created_at,
    mi.kind AS kind, mi.sidc AS sidc, COALESCE(mi.name, ov.name, lov.name, ms.name) AS name,
    COALESCE(ms.id, mi.id, ov.id, lk.id) IS NOT NULL AS present, ${synced ? PROTECTS_SQL : '0'} AS protects
  FROM sync_problems p ${JOINS('p.table_name', 'p.id')}
  -- Acknowledged (Got it, in earlier versions): kept, no longer shown.
  WHERE p.acknowledged_at IS NULL AND NOT ${RETRYING_SQL}`;

export const VISIBLE_TABLES = [Tables.missions, Tables.mapItems, Tables.overlays, Tables.mapItemOverlays];

function categoryOf(table: string, kind: string | null, sidc: string | null): ItemCategory | 'overlay' | 'mission' {
  if (table === Tables.missions) return 'mission';
  if (table === Tables.mapItems) return itemCategory({ kind: kind ?? 'point', sidc });
  return 'overlay';
}

type State = { waiting: StateRow[]; problems: (StateRow & { problem: SyncProblem })[]; missionIds: string[] };

function observeWaiting(db: AppDb): Observable<StateRow[]> {
  return db.watch<WaitingRaw>(WAITING_SQL, [], ['ps_crud', ...VISIBLE_TABLES]).pipe(
    map((rows) => {
      const seen = new Set<string>();
      const out: StateRow[] = [];
      for (const r of rows) {
        const table = deviceTable(r.type);
        // A deleted mission is gone from the list; any other delete is placed by its old mission_id.
        if (!table || (r.op === 'DELETE' && table === Tables.missions) || seen.has(r.id)) continue;
        seen.add(r.id);
        out.push({ table, id: r.id, missionId: r.mission_id, category: categoryOf(table, r.kind, r.sidc), name: r.name ?? '', deleted: r.op === 'DELETE' });
      }
      return out;
    }),
  );
}

function observeProblems(db: AppDb, synced: boolean): Observable<State['problems']> {
  return db.watch<ProblemRaw>(PROBLEMS_SQL(synced), [], [Tables.syncProblems, Tables.syncRestoredRows, 'ps_crud', ...VISIBLE_TABLES]).pipe(
    map((rows) =>
      rows.map((r) => ({
        table: r.table_name,
        id: r.id,
        missionId: r.mission_id,
        category: categoryOf(r.table_name, r.kind, r.sidc),
        name: r.name ?? '',
        affiliation: categoryOf(r.table_name, r.kind, r.sidc) === 'unit' && r.sidc ? affiliationOf(r.sidc) : null,
        gone: !r.present,
        protects: !!r.protects,
        problem: {
          rowId: r.id,
          table: r.table_name,
          missionId: r.mission_id,
          code: r.code,
          field: r.field,
          detail: r.detail,
          createdAt: r.created_at,
        },
      })),
    ),
  );
}

const key = (state: State) =>
  JSON.stringify([state.waiting, state.problems.map((p) => [p.id, p.problem.code, p.problem.field, p.problem.detail, p.problem.createdAt, p.name, p.category, p.affiliation, p.gone, p.protects]), state.missionIds]);

function observeState(db: AppDb, synced: boolean): Observable<State> {
  // The shared missions only: a personal one stays on this device and syncs with no one, so it is never "Synced".
  const missionIds = synced
    ? db
        .watch<{ id: string }>(`SELECT id FROM missions WHERE id IN ${SHARED_IDS}`, [], [Tables.missions, Tables.syncCopiedMissions, SYNCED_TABLE_NAMES.missions])
        .pipe(map((rows) => rows.map((r) => r.id)))
    : of([]);
  return combineLatest([synced ? observeWaiting(db) : of([]), observeProblems(db, synced), missionIds]).pipe(
    map(([waiting, problems, ids]) => ({ waiting, problems, missionIds: ids })),
    distinctUntilChanged((a, b) => key(a) === key(b)),
  );
}

/** Each mission's mark; `fixing` beats `waiting`. Empty when the file isn't synced and has no problems. */
export function observeMissionMarks(db: AppDb, synced: boolean): Observable<Map<string, SyncMark>> {
  return observeState(db, synced).pipe(
    map((state) => {
      const marks = new Map<string, SyncMark>();
      for (const id of state.missionIds) marks.set(id, 'synced');
      for (const row of state.waiting) if (row.missionId) marks.set(row.missionId, 'waiting');
      for (const row of state.problems) marks.set(row.problem.missionId, 'fixing');
      return marks;
    }),
  );
}

/** One row's mark and problem: null mark when there is nothing to show. */
export function observeItemMark(db: AppDb, itemId: string, synced: boolean): Observable<{ mark: SyncMark | null; problem: SyncProblem | null }> {
  // Whether the item's mission is shared: an item of a personal mission syncs with no one, so it has no mark (only a
  // problem a pre-check found).
  const shared = synced
    ? db
        .watch<{ shared: number }>(`SELECT 1 AS shared FROM ${Tables.mapItems} WHERE id = ? AND mission_id IN ${SHARED_IDS}`, [itemId], [
          Tables.mapItems,
          Tables.syncCopiedMissions,
          SYNCED_TABLE_NAMES.missions,
        ])
        .pipe(
          map((rows) => rows.length > 0),
          distinctUntilChanged(),
        )
    : of(false);
  return combineLatest([observeState(db, synced), shared]).pipe(
    map(([state, isShared]) => {
      const problem = state.problems.find((p) => p.id === itemId)?.problem ?? null;
      if (problem) return { mark: 'fixing' as const, problem };
      if (!isShared) return { mark: null, problem: null };
      return { mark: state.waiting.some((w) => w.id === itemId) ? ('waiting' as const) : ('synced' as const), problem: null };
    }),
    // The same mark again (the item's mission read a moment after the state) changes nothing.
    distinctUntilChanged((a, b) => a.mark === b.mark && JSON.stringify(a.problem) === JSON.stringify(b.problem)),
  );
}

/** A mission's changes still to upload and rows to fix, for its activity sheet. */
/**
 * Whether a mission is shared, live: in a synced file, once it has been shared (or joined); a mission of a file that
 * doesn't sync never is. A personal mission stays on this device and syncs with no one.
 */
export function observeMissionShared(db: AppDb, missionId: string, synced: boolean): Observable<boolean> {
  if (!synced) return of(false);
  return db
    .watch<{ shared: number }>(`SELECT 1 AS shared WHERE ? IN ${SHARED_IDS}`, [missionId], [Tables.syncCopiedMissions, SYNCED_TABLE_NAMES.missions])
    .pipe(
      map((rows) => rows.length > 0),
      distinctUntilChanged(),
    );
}

export function observeMissionActivity(
  db: AppDb,
  missionId: string,
  synced: boolean,
): Observable<{ fixing: ActivityRow[]; waiting: ActivityRow[] }> {
  return observeState(db, synced).pipe(
    map((state) => {
      const fixing = state.problems.filter((p) => p.problem.missionId === missionId).map((p): ActivityRow => ({ itemId: p.id, category: p.category, name: p.name, problem: p.problem, deleted: null, gone: p.gone ?? false, protects: p.protects ?? false, affiliation: p.affiliation ?? null }));
      const fixingIds = new Set(fixing.map((r) => r.itemId));
      const queued = state.waiting.filter((w) => w.missionId === missionId && !fixingIds.has(w.id));
      const waiting = queued.map((w): ActivityRow => ({
        itemId: w.id,
        category: w.category,
        name: w.name,
        problem: null,
        deleted: w.deleted ? (DELETED_KIND[w.table] ?? null) : null,
        gone: false,
        protects: false,
      }));
      return { fixing, waiting };
    }),
  );
}

/** A mission's badge: null when there is nothing to show. */
export function observeMissionBadge(db: AppDb, missionId: string, synced: boolean): Observable<SyncMark | null> {
  return observeMissionMarks(db, synced).pipe(
    map((marks) => marks.get(missionId) ?? null),
    distinctUntilChanged(),
  );
}

/** A whole mission refused even restored, as the Missions list shows it: from its hidden originals. */
export type RefusedMission = {
  /** The refused restored copy's id: its problem's, for Try again (`retryRestore`). */
  rowId: string;
  /** The original mission's id. */
  missionId: string;
  name: string;
  counts: CategoryCounts;
  /** The original's times, so it sorts with the other missions where it was. */
  createdAt: number;
  lastOpenedAt: number | null;
};

type RefusedRaw = {
  row_id: string;
  mission_id: string;
  name: string;
  created_at: number;
  last_opened_at: number | null;
  symbols: number | null;
  points: number | null;
  lines: number | null;
  polygons: number | null;
};

const POINT_SIDC_LIST = POINT_SIDCS.map(() => '?').join(', ');

/**
 * Every whole mission refused even restored (`restore_refused` on table `missions`), read from its hidden originals
 * (`local_*`) through `sync_restored_rows`: its name, counts (as `observeMissionCategoryCounts` counts them) and
 * the original's times. Acknowledged or not, it stays listed until Try again succeeds; one being tried again (its copy
 * waiting to upload) is on the list as itself instead.
 */
export function observeRefusedMissions(db: AppDb): Observable<RefusedMission[]> {
  return db
    .watch<RefusedRaw>(
      `SELECT p.id AS row_id, o.id AS mission_id, o.name, o.created_at,
         (SELECT MAX(v.last_opened_at) FROM ${Tables.missionViewState} v WHERE v.mission_id = o.id) AS last_opened_at,
         (SELECT SUM(CASE WHEN i.kind = 'point' THEN 1 ELSE 0 END) FROM local_${Tables.mapItems} i WHERE i.mission_id = o.id) AS symbols,
         (SELECT SUM(CASE WHEN i.kind = 'point' AND i.sidc IN (${POINT_SIDC_LIST}) THEN 1 ELSE 0 END) FROM local_${Tables.mapItems} i WHERE i.mission_id = o.id) AS points,
         (SELECT SUM(CASE WHEN i.kind = 'line' THEN 1 ELSE 0 END) FROM local_${Tables.mapItems} i WHERE i.mission_id = o.id) AS lines,
         (SELECT SUM(CASE WHEN i.kind = 'polygon' THEN 1 ELSE 0 END) FROM local_${Tables.mapItems} i WHERE i.mission_id = o.id) AS polygons
       FROM ${Tables.syncProblems} p
       JOIN ${Tables.syncRestoredRows} r ON r.id = p.id
       JOIN local_${Tables.missions} o ON o.id = r.restored_from
       WHERE p.code = '${RESTORE_REFUSED}' AND p.table_name = '${Tables.missions}' AND NOT ${RETRYING_SQL}
       ORDER BY p.id`,
      [...POINT_SIDCS],
      [Tables.syncProblems, Tables.syncRestoredRows, Tables.missionViewState, 'ps_crud'],
    )
    .pipe(
      map((rows) =>
        rows.map((r) => {
          const symbols = r.symbols ?? 0;
          const points = r.points ?? 0;
          return {
            rowId: r.row_id,
            missionId: r.mission_id,
            name: r.name,
            counts: { units: Math.max(0, symbols - points), points, lines: r.lines ?? 0, polygons: r.polygons ?? 0 },
            createdAt: r.created_at,
            lastOpenedAt: r.last_opened_at ?? null,
          };
        }),
      ),
      distinctUntilChanged((a, b) => JSON.stringify(a) === JSON.stringify(b)),
    );
}
