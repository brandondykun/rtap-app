import { combineLatest, distinctUntilChanged, map, type Observable } from 'rxjs';

import { QUEUE_FROM, QUEUED_MISSION_ID, VISIBLE_TABLES } from '@/features/sync/repository';
import type { AppDb } from '@/lib/db/app-db';
import { Tables } from '@/lib/db/schema';
import { deviceTable, READ_ONLY_SYNCED_TABLES, SYNCED_TABLE_NAMES } from '@/lib/db/sync-config';

import { HISTORY_DAYS } from './device-log';
import { groupRows, type HistoryEntry, type HistoryRow, MEMBER_ACTIONS, mergeEntries } from './rows';

const DAY_MS = 86_400_000;

type Subject = HistoryEntry['subject'];
type Action = HistoryEntry['action'];

const SUBJECTS: readonly Subject[] = ['mission', 'map_item', 'overlay', 'map_item_overlay'];
const ACTIONS: readonly Action[] = ['created', 'updated', 'deleted'];
const inList = (values: readonly string[]) => values.map((v) => `'${v}'`).join(', ');

/** SQL true for a server event Activity lists (its subjects and actions): map changes and members; not invites or join requests. */
export const LISTED_EVENT = `((subject IN (${inList(SUBJECTS)}) AND action IN (${inList(ACTIONS)})) OR (subject = 'member' AND action IN (${inList(MEMBER_ACTIONS)})))`;

const SUBJECT_OF_TABLE: Record<string, Subject> = {
  [Tables.missions]: 'mission',
  [Tables.mapItems]: 'map_item',
  [Tables.overlays]: 'overlay',
  [Tables.mapItemOverlays]: 'map_item_overlay',
};

const ACTION_OF_OP: Record<string, Action> = { PUT: 'created', PATCH: 'updated', DELETE: 'deleted' };

/** Bookkeeping columns a queued change carries that are not what the person changed. */
const NOT_CHANGES = new Set(['id', 'updated_at', 'created_at', 'created_by', 'updated_by', 'mission_id']);

// A first copy (a file starting to sync) uploads every row as new: the server's "added" by this account, and the queued
// PUT, for a row the device log has its own "added" for. Left out in SQL, so a page's LIMIT and `more` count only rows
// shown (mergeEntries keeps the same rule as a backstop).
const DEVICE_CREATED = `SELECT subject_id FROM ${Tables.activityLog} WHERE mission_id = ? AND action = 'created'`;

/**
 * Each source reads only its newest `limit + 1` rows of the mission inside the window (never the whole log): the extra
 * row only tells that there is more. Invites and join requests (other subjects) aren't listed.
 */
const SERVER_SQL = `
  SELECT id, actor_public_id, actor_callsign, occurred_at, subject, subject_id, action, changed_fields, new_values,
    subject_name, item_kind, sidc
  FROM ${Tables.missionEvents}
  WHERE mission_id = ? AND occurred_at >= ? AND ${LISTED_EVENT}
    AND NOT (action = 'created' AND COALESCE(actor_public_id = ?, 0) = 1 AND subject_id IN (${DEVICE_CREATED}))
  ORDER BY occurred_at DESC, CAST(id AS INTEGER) DESC
  LIMIT ?`;

const DEVICE_SQL = `
  SELECT id, occurred_at, subject, subject_id, action, changed_fields, new_values, subject_name, item_kind, sidc
  FROM ${Tables.activityLog}
  WHERE mission_id = ? AND occurred_at >= ?
  ORDER BY occurred_at DESC, id DESC
  LIMIT ?`;

const LINK_TYPE = `'${SYNCED_TABLE_NAMES.map_item_overlays}'`;

/**
 * A queued row's `column` as its subject's newest event or device log entry had it: a queued DELETE has no data and its
 * row is gone, so its name and kind come from its history. `expr` reads the value from one history row.
 */
const LAST_KNOWN = (expr: string) => `(
  SELECT v FROM (
    SELECT ${expr} AS v, occurred_at FROM ${Tables.missionEvents} WHERE mission_id = q.mission_id AND subject_id = q.row_id
    UNION ALL
    SELECT ${expr} AS v, occurred_at FROM ${Tables.activityLog} WHERE mission_id = q.mission_id AND subject_id = q.row_id
  ) ORDER BY occurred_at DESC LIMIT 1)`;

// The name a history row leaves its subject with: a rename's new name (its `subject_name` is the one before).
const NAME_AFTER = `COALESCE(CASE WHEN json_valid(new_values) THEN json_extract(new_values, '$.name') END, subject_name)`;

// A queued DELETE's edit time: its metadata's integer `updated_at` (the metadata is JSON text inside the queued JSON).
const DELETED_AT = `(SELECT CASE WHEN json_valid(m) AND json_type(m, '$.updated_at') = 'integer' THEN json_extract(m, '$.updated_at') END
  FROM (SELECT json_extract(c.data, '$.metadata') AS m))`;

// A queued change placed in its mission as the Activity panel's waiting list places it (`QUEUE_FROM`), with the names
// of its current rows (a link's item and overlay by its row's ids or, once that row is gone, by its data's), and, for
// one whose row is gone, the name and kind its history last had. A queued change's time: an add's `created_at` (when
// the row was made, as the server dates it), else its data's `updated_at` (`created_at` for a link), a DELETE's from
// its metadata, else its row's; null (now) when all are gone. The queue is in the order the changes were made, so its
// id orders it newest first. Rows with no history row (a queued mission DELETE, an unknown table) and a first copy's
// PUTs and edits of only bookkeeping are left out here, so they don't count toward the page.
const QUEUE_SQL = `
  SELECT q.*, ${LAST_KNOWN(NAME_AFTER)} AS last_name, ${LAST_KNOWN('item_kind')} AS last_kind,
    ${LAST_KNOWN('sidc')} AS last_sidc
  FROM (
    SELECT * FROM (
      SELECT c.id AS crud_id, json_extract(c.data, '$.type') AS type, json_extract(c.data, '$.id') AS row_id,
        json_extract(c.data, '$.op') AS op, json_extract(c.data, '$.data') AS data, ${QUEUED_MISSION_ID} AS mission_id,
        json_extract(c.data, '$.old.name') AS old_name,
        COALESCE(CASE WHEN json_extract(c.data, '$.op') = 'PUT' THEN json_extract(c.data, '$.data.created_at') END,
          json_extract(c.data, '$.data.updated_at'), json_extract(c.data, '$.data.created_at'), ${DELETED_AT},
          mi.updated_at, ov.updated_at, lk.created_at, ms.updated_at) AS at,
        COALESCE(mi.name, ov.name, ms.name) AS name, COALESCE(mi.kind, li.kind) AS kind, COALESCE(mi.sidc, li.sidc) AS sidc,
        li.name AS link_item, lo.name AS link_overlay
      FROM ${QUEUE_FROM}
        LEFT JOIN map_items li ON json_extract(c.data, '$.type') = ${LINK_TYPE}
          AND li.id = COALESCE(lk.map_item_id, json_extract(c.data, '$.data.map_item_id'))
        LEFT JOIN overlays lo ON json_extract(c.data, '$.type') = ${LINK_TYPE}
          AND lo.id = COALESCE(lk.overlay_id, json_extract(c.data, '$.data.overlay_id'))
    )
    WHERE mission_id = ? AND (at IS NULL OR at >= ?) AND type IN (${inList(Object.values(SYNCED_TABLE_NAMES))})
      AND NOT (op = 'DELETE' AND type = '${SYNCED_TABLE_NAMES.missions}')
      AND NOT (op = 'PUT' AND row_id IN (${DEVICE_CREATED}))
      -- An edit of only bookkeeping (deleting an item moves the mission's updated_at): the server logs none either.
      AND NOT (op = 'PATCH' AND NOT EXISTS (SELECT 1 FROM json_each(CASE WHEN json_valid(data) THEN data ELSE '{}' END) WHERE key NOT IN (${inList([...NOT_CHANGES])})))
    ORDER BY crud_id DESC
    LIMIT ?
  ) q
  ORDER BY q.crud_id DESC`;

const MISSION_SQL = `SELECT created_at FROM ${Tables.missions} WHERE id = ?`;

type ServerRaw = {
  id: string;
  actor_public_id: string | null;
  actor_callsign: string | null;
  occurred_at: number;
  subject: Subject;
  subject_id: string;
  action: Action;
  changed_fields: string | null;
  new_values: string | null;
  subject_name: string | null;
  item_kind: string | null;
  sidc: string | null;
};

type DeviceRaw = Omit<ServerRaw, 'actor_public_id' | 'actor_callsign'>;

type QueueRaw = {
  crud_id: number;
  type: string;
  row_id: string;
  op: string;
  data: string | null;
  mission_id: string;
  at: number | null;
  name: string | null;
  kind: string | null;
  sidc: string | null;
  link_item: string | null;
  link_overlay: string | null;
  old_name: string | null;
  last_name: string | null;
  last_kind: string | null;
  last_sidc: string | null;
};

function parseJson(text: string | null): unknown {
  if (!text) return null;
  try {
    return JSON.parse(text);
  } catch {
    return null;
  }
}

/** A JSON list of strings; [] for anything else (a malformed synced row must not break the history). */
function parseList(text: string | null): string[] {
  const value = parseJson(text);
  return Array.isArray(value) ? value.filter((v): v is string => typeof v === 'string') : [];
}

/** A JSON object; {} for anything else. */
function parseObject(text: string | null): Record<string, unknown> {
  const value = parseJson(text);
  return typeof value === 'object' && value !== null && !Array.isArray(value) ? (value as Record<string, unknown>) : {};
}

const str = (v: unknown): string | null => (typeof v === 'string' ? v : null);

function serverEntry(r: ServerRaw, missionId: string, selfPublicId: string | null): HistoryEntry {
  return {
    key: `s:${r.id}`,
    source: 'server',
    self: selfPublicId !== null && r.actor_public_id === selfPublicId,
    callsign: r.actor_callsign ?? '',
    missionId,
    subject: r.subject,
    subjectId: r.subject_id,
    action: r.action,
    fields: parseList(r.changed_fields),
    values: parseObject(r.new_values),
    subjectName: r.subject_name ?? '',
    itemKind: r.item_kind || null,
    sidc: r.sidc || null,
    at: r.occurred_at,
    seq: Number(r.id),
  };
}

function deviceEntry(r: DeviceRaw, missionId: string): HistoryEntry {
  return {
    key: `d:${r.id}`,
    source: 'device',
    self: true,
    callsign: '',
    missionId,
    subject: r.subject,
    subjectId: r.subject_id,
    action: r.action,
    fields: parseList(r.changed_fields),
    values: parseObject(r.new_values),
    subjectName: r.subject_name ?? '',
    itemKind: r.item_kind || null,
    sidc: r.sidc || null,
    at: r.occurred_at,
  };
}

/** A queued change as an entry; null for one with no history row (QUEUE_SQL already leaves those out). */
function queueEntry(r: QueueRaw, missionId: string, now: number): HistoryEntry | null {
  const table = deviceTable(r.type);
  const action = ACTION_OF_OP[r.op];
  if (!table || !action || (action === 'deleted' && table === Tables.missions)) return null;
  const subject = SUBJECT_OF_TABLE[table];
  const data = parseObject(r.data);
  const values = Object.fromEntries(Object.entries(data).filter(([k]) => !NOT_CHANGES.has(k)));
  // Only bookkeeping changed (QUEUE_SQL leaves these out too): nothing the person did.
  if (action === 'updated' && Object.keys(values).length === 0) return null;
  // A link's item and overlay, by name now or, once gone, as its history last named them ("<item> → <overlay>").
  const [lastItem, ...lastOverlay] = (r.last_name ?? '').split(' → ');
  const linkItem = r.link_item ?? (lastItem || null);
  const linkOverlay = r.link_overlay ?? (lastOverlay.join(' → ') || null);
  const subjectName =
    subject === 'map_item_overlay'
      ? linkItem !== null || linkOverlay !== null
        ? `${linkItem ?? ''} → ${linkOverlay ?? ''}`
        : ''
      : action === 'updated'
        ? // The name before the change, as the server and the device log keep it.
          (r.old_name ?? r.name ?? r.last_name ?? '')
        : (str(data.name) ?? r.name ?? r.last_name ?? '');
  // The kind and symbol from its data or row while there is one, else from its history.
  const kind = str(data.kind) ?? r.kind;
  return {
    key: `q:${r.crud_id}`,
    source: 'queue',
    self: true,
    callsign: '',
    missionId,
    subject,
    subjectId: r.row_id,
    action,
    fields: Object.keys(values),
    values,
    subjectName,
    itemKind: kind ?? (r.last_kind || null),
    sidc: kind !== null ? (str(data.sidc) ?? r.sidc) : r.last_sidc || null,
    at: r.at ?? now,
  };
}

export type History = { rows: HistoryRow[]; more: boolean; missionOlderThanWindow: boolean };

/**
 * The time of a source's oldest row kept on the page (its first `limit`), when it has more than `limit`; else none. The
 * minimum, not the last: the queue is in the order changes were made, which is not always their times' order.
 */
function pageEnd(times: number[], limit: number): number {
  return times.length > limit ? Math.min(...times.slice(0, limit)) : -Infinity;
}

/**
 * A mission's history, live: the server's event log (synced), changes still in the upload queue, and this device's own
 * log, each read as its newest `limit` rows inside the last `HISTORY_DAYS` days, then merged and grouped. A source with
 * more than `limit` rows ends the page at its oldest row kept: older rows of the other sources wait for the next page,
 * so nothing between is skipped. `more` is true when any source had more than `limit` rows (a bigger `limit` reads
 * further back). `missionOlderThanWindow`: the mission was created before the window, so its oldest changes are not
 * shown.
 */
export function observeHistory(
  db: AppDb,
  missionId: string,
  opts: { limit: number; selfPublicId: string | null; now: number },
): Observable<History> {
  const { limit, selfPublicId, now } = opts;
  const since = now - HISTORY_DAYS * DAY_MS;
  return combineLatest([
    db.watch<ServerRaw>(SERVER_SQL, [missionId, since, selfPublicId, missionId, limit + 1], [...READ_ONLY_SYNCED_TABLES, Tables.activityLog]),
    db.watch<QueueRaw>(QUEUE_SQL, [missionId, since, missionId, limit + 1], ['ps_crud', ...VISIBLE_TABLES, ...READ_ONLY_SYNCED_TABLES, Tables.activityLog]),
    db.watch<DeviceRaw>(DEVICE_SQL, [missionId, since, limit + 1], [Tables.activityLog]),
    db.watch<{ created_at: number | null }>(MISSION_SQL, [missionId], [Tables.missions]),
  ]).pipe(
    map(([server, queue, device, mission]): History => {
      const more = server.length > limit || queue.length > limit || device.length > limit;
      const end = Math.max(
        pageEnd(server.map((r) => r.occurred_at), limit),
        pageEnd(queue.map((r) => r.at ?? now), limit),
        pageEnd(device.map((r) => r.occurred_at), limit),
      );
      const merged = mergeEntries(
        server.slice(0, limit).map((r) => serverEntry(r, missionId, selfPublicId)),
        queue
          .slice(0, limit)
          .map((r) => queueEntry(r, missionId, now))
          .filter((e): e is HistoryEntry => e !== null),
        device.slice(0, limit).map((r) => deviceEntry(r, missionId)),
      );
      const entries = merged.filter((e) => e.at >= end);
      const createdAt = mission[0]?.created_at;
      return { rows: groupRows(entries), more, missionOlderThanWindow: createdAt != null && createdAt < since };
    }),
    distinctUntilChanged((a, b) => JSON.stringify(a) === JSON.stringify(b)),
  );
}

/** PowerSync's full sync priority: its status at this priority is the whole download's. */
const FULL_SYNC_PRIORITY = 2147483647;

/**
 * When this file last finished a full download (ms), as PowerSync keeps it across launches; null when it never has. The
 * core extension reports it (in microseconds) per priority, as the SDK's own `currentStatus.lastSyncedAt` reads it.
 */
export async function lastSyncedAt(db: AppDb): Promise<number | null> {
  const row = await db.getOptional<{ status: string }>('SELECT powersync_offline_sync_status() AS status');
  const status = parseObject(row?.status ?? null) as { priority_status?: unknown };
  const priorities = Array.isArray(status.priority_status) ? (status.priority_status as { priority: number; last_synced_at: number | null }[]) : [];
  const full = priorities.find((p) => p?.priority === FULL_SYNC_PRIORITY);
  return full?.last_synced_at != null ? Math.floor(full.last_synced_at / 1000) : null;
}
