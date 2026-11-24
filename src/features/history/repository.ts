import { combineLatest, distinctUntilChanged, map, type Observable } from 'rxjs';

import { QUEUE_FROM, QUEUED_MISSION_ID, VISIBLE_TABLES } from '@/features/sync/repository';
import type { AppDb } from '@/lib/db/app-db';
import { Tables } from '@/lib/db/schema';
import { deviceTable, READ_ONLY_SYNCED_TABLES, SYNCED_TABLE_NAMES } from '@/lib/db/sync-config';

import { HISTORY_DAYS } from './device-log';
import { groupRows, type HistoryEntry, type HistoryRow, mergeEntries } from './rows';

const DAY_MS = 86_400_000;

type Subject = HistoryEntry['subject'];
type Action = HistoryEntry['action'];

const SUBJECTS: readonly Subject[] = ['mission', 'map_item', 'overlay', 'map_item_overlay'];
const ACTIONS: readonly Action[] = ['created', 'updated', 'deleted'];
const inList = (values: readonly string[]) => values.map((v) => `'${v}'`).join(', ');

const SUBJECT_OF_TABLE: Record<string, Subject> = {
  [Tables.missions]: 'mission',
  [Tables.mapItems]: 'map_item',
  [Tables.overlays]: 'overlay',
  [Tables.mapItemOverlays]: 'map_item_overlay',
};

const ACTION_OF_OP: Record<string, Action> = { PUT: 'created', PATCH: 'updated', DELETE: 'deleted' };

/** Bookkeeping columns a queued change carries that are not what the person changed. */
const NOT_CHANGES = new Set(['id', 'updated_at', 'created_at', 'created_by', 'updated_by', 'mission_id']);

/**
 * Each source reads only its newest `limit + 1` rows of the mission inside the window (never the whole log): the extra
 * row only tells that there is more. Members and invites (other subjects and actions) are left to the sharing step.
 */
const SERVER_SQL = `
  SELECT id, actor_public_id, actor_callsign, occurred_at, subject, subject_id, action, changed_fields, new_values,
    subject_name, item_kind, sidc
  FROM ${Tables.missionEvents}
  WHERE mission_id = ? AND occurred_at >= ? AND subject IN (${inList(SUBJECTS)}) AND action IN (${inList(ACTIONS)})
  ORDER BY occurred_at DESC, CAST(id AS INTEGER) DESC
  LIMIT ?`;

const DEVICE_SQL = `
  SELECT id, occurred_at, subject, subject_id, action, changed_fields, new_values, subject_name, item_kind, sidc
  FROM ${Tables.activityLog}
  WHERE mission_id = ? AND occurred_at >= ?
  ORDER BY occurred_at DESC, id DESC
  LIMIT ?`;

const LINK_TYPE = `'${SYNCED_TABLE_NAMES.map_item_overlays}'`;

// A queued change placed in its mission as the Activity panel's waiting list places it (`QUEUE_FROM`), with the names
// of its current rows (a link's item and overlay by its row's ids or, once that row is gone, by its data's). A queued
// change has no time of its own: its data's `updated_at` (`created_at` for a link), else its row's; null (now) when
// both are gone. The queue is in the order the changes were made, so its id orders it newest first.
const QUEUE_SQL = `
  SELECT * FROM (
    SELECT c.id AS crud_id, json_extract(c.data, '$.type') AS type, json_extract(c.data, '$.id') AS row_id,
      json_extract(c.data, '$.op') AS op, json_extract(c.data, '$.data') AS data, ${QUEUED_MISSION_ID} AS mission_id,
      COALESCE(json_extract(c.data, '$.data.updated_at'), json_extract(c.data, '$.data.created_at'), mi.updated_at,
        ov.updated_at, lk.created_at, ms.updated_at) AS at,
      COALESCE(mi.name, ov.name, ms.name) AS name, COALESCE(mi.kind, li.kind) AS kind, COALESCE(mi.sidc, li.sidc) AS sidc,
      li.name AS link_item, lo.name AS link_overlay
    FROM ${QUEUE_FROM}
      LEFT JOIN map_items li ON json_extract(c.data, '$.type') = ${LINK_TYPE}
        AND li.id = COALESCE(lk.map_item_id, json_extract(c.data, '$.data.map_item_id'))
      LEFT JOIN overlays lo ON json_extract(c.data, '$.type') = ${LINK_TYPE}
        AND lo.id = COALESCE(lk.overlay_id, json_extract(c.data, '$.data.overlay_id'))
  )
  WHERE mission_id = ? AND (at IS NULL OR at >= ?)
  ORDER BY crud_id DESC
  LIMIT ?`;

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
};

function parseJson<T>(text: string | null, fallback: T): T {
  if (!text) return fallback;
  try {
    return (JSON.parse(text) as T) ?? fallback;
  } catch {
    return fallback;
  }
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
    fields: parseJson<string[]>(r.changed_fields, []),
    values: parseJson<Record<string, unknown>>(r.new_values, {}),
    subjectName: r.subject_name ?? '',
    itemKind: r.item_kind || null,
    sidc: r.sidc || null,
    at: r.occurred_at,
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
    fields: parseJson<string[]>(r.changed_fields, []),
    values: parseJson<Record<string, unknown>>(r.new_values, {}),
    subjectName: r.subject_name ?? '',
    itemKind: r.item_kind || null,
    sidc: r.sidc || null,
    at: r.occurred_at,
  };
}

/** A queued change as an entry; null for one with no history row (a queued mission DELETE, an unknown table). */
function queueEntry(r: QueueRaw, missionId: string, now: number): HistoryEntry | null {
  const table = deviceTable(r.type);
  const action = ACTION_OF_OP[r.op];
  if (!table || !action || (action === 'deleted' && table === Tables.missions)) return null;
  const subject = SUBJECT_OF_TABLE[table];
  const data = parseJson<Record<string, unknown>>(r.data, {});
  const values = Object.fromEntries(Object.entries(data).filter(([k]) => !NOT_CHANGES.has(k)));
  const subjectName =
    subject === 'map_item_overlay'
      ? r.link_item !== null || r.link_overlay !== null
        ? `${r.link_item ?? ''} → ${r.link_overlay ?? ''}`
        : ''
      : (str(data.name) ?? r.name ?? '');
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
    itemKind: str(data.kind) ?? r.kind,
    sidc: str(data.sidc) ?? r.sidc,
    at: r.at ?? now,
  };
}

export type History = { rows: HistoryRow[]; more: boolean; missionOlderThanWindow: boolean };

/**
 * A mission's history, live: the server's event log (synced), changes still in the upload queue, and this device's own
 * log, each read as its newest `limit` rows inside the last `HISTORY_DAYS` days, then merged and grouped. `more` is true
 * when any source had more than `limit` rows (a bigger `limit` reads further back). `missionOlderThanWindow`: the
 * mission was created before the window, so its oldest changes are not shown.
 */
export function observeHistory(
  db: AppDb,
  missionId: string,
  opts: { limit: number; selfPublicId: string | null; now: number },
): Observable<History> {
  const { limit, selfPublicId, now } = opts;
  const since = now - HISTORY_DAYS * DAY_MS;
  const params = [missionId, since, limit + 1];
  return combineLatest([
    db.watch<ServerRaw>(SERVER_SQL, params, [...READ_ONLY_SYNCED_TABLES]),
    db.watch<QueueRaw>(QUEUE_SQL, params, ['ps_crud', ...VISIBLE_TABLES]),
    db.watch<DeviceRaw>(DEVICE_SQL, params, [Tables.activityLog]),
    db.watch<{ created_at: number | null }>(MISSION_SQL, [missionId], [Tables.missions]),
  ]).pipe(
    map(([server, queue, device, mission]): History => {
      const more = server.length > limit || queue.length > limit || device.length > limit;
      const entries = mergeEntries(
        server.slice(0, limit).map((r) => serverEntry(r, missionId, selfPublicId)),
        queue
          .slice(0, limit)
          .map((r) => queueEntry(r, missionId, now))
          .filter((e): e is HistoryEntry => e !== null),
        device.slice(0, limit).map((r) => deviceEntry(r, missionId)),
      );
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
  const status = parseJson<{ priority_status?: { priority: number; last_synced_at: number | null }[] }>(row?.status ?? null, {});
  const full = status.priority_status?.find((p) => p.priority === FULL_SYNC_PRIORITY);
  return full?.last_synced_at != null ? Math.floor(full.last_synced_at / 1000) : null;
}
