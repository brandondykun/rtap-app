import { type CommonPowerSyncDatabase, type CrudEntry, type PowerSyncBackendConnector, UpdateType } from '@powersync/common';

import { api } from '@/lib/api/client';
import { toFailure } from '@/lib/api/errors';
import type { components } from '@/lib/api/schema';
import { type AppDb, type AppDbTx, fromPowerSync } from '@/lib/db/app-db';
import { SERVER_OWNED_COLUMNS, Tables } from '@/lib/db/schema';
import { deviceTable, READ_ONLY_SYNCED_TABLES, type SyncedTable } from '@/lib/db/sync-config';

import { reportSuspect } from '@/lib/monitoring/sentry';

import { appVersionKey } from './app-version';
import { restoreOriginalsIn } from './first-copy';
import { recordProblemsIn, RESTORE_REFUSED, type SyncProblem } from './problems';

type SyncLimits = components['schemas']['SyncLimits'];
type OperationRequest = components['schemas']['OperationRequest'];
/**
 * A departure's reason, as the departures list types it: `mission_departing` sends the departing member row's reason,
 * which includes a mission taken off the server (`not_covered`, `kept_on_device`).
 */
export type DepartureReason = components['schemas']['DepartureReasonEnum'];

const DEPARTURE_REASONS: readonly string[] = ['removed', 'mission_deleted', 'left', 'force_removed', 'not_covered', 'kept_on_device'] satisfies DepartureReason[];

/**
 * How the account is departing a mission, from a `mission_departing` error's `data`: the reason (null if it sent none
 * known), the departure's token (each device's copy is recorded by it; null if it sent none) and whether the user kept a copy
 * (false only for a leave without one).
 */
export type MissionDeparting = { reason: DepartureReason | null; token: string | null; keepCopy: boolean };

export type ConnectorHooks = {
  /**
   * Whether the signed-in account owns the file this connector serves. Checked before every pass and upload, so one
   * account's queue is never sent with another account's pass, whatever disconnects missed.
   */
  ownsFile(): boolean;
  /** The server has no sync service (503 `sync_unavailable`). */
  onUnavailable(): void;
  /** Changes the server refused or set aside, as recorded in `sync_problems`. */
  onProblems(problems: SyncProblem[]): void;
  /** The upload limits that came with a new pass. */
  onLimits(limits: SyncLimits): void;
  /** A new pass, good until `expiresAt` (ms). */
  onPass?(expiresAt: number): void;
  /**
   * The server answered `422 mission_departing`: the account left the mission (e.g. on its other phone), as `departing`
   * says (why, the departure's token, and whether a copy is kept). Runs inside the upload's write, before the
   * transaction completes without the mission's changes: keep them (the departure copy), unless the owner force removed
   * the account or the user left without a copy. Without it, such a transaction stays queued.
   */
  onMissionDeparting?(tx: AppDbTx, missionId: string, departing: MissionDeparting): Promise<void>;
  /** After a transaction completed with `onMissionDeparting` run for it. */
  onDeparted?(): void;
  /**
   * The server set operations on `missionId` aside because the edits can't count: `mission_not_running` (a member's
   * edit to a mission that wasn't running), `not_covered` (the owner's edit to their mission nothing pays for: frozen on
   * the server, so the next sync would put the original back) or the older `edited_while_lapsed`. Runs once per mission
   * and reason inside
   * the upload's write, before anything is recorded or the transaction completes: keep the edits (in a copy). Without
   * it, only the problems are recorded.
   */
  onEditedWhileLapsed?(tx: AppDbTx, missionId: string, reason: KeptInCopy): Promise<void>;
  /**
   * Before the upload's write, when the server set operations aside for one of those reasons and `onEditedWhileLapsed`
   * keeps them: brings up to date what the copy depends on (the account's `/me`), outside the write so no network call
   * holds it. A failure (offline) is logged and the copy is made with what the phone already knows.
   */
  beforeEditedWhileLapsed?(): Promise<void>;
  /**
   * The server set a mission aside as `no_entitlement` or `mission_limit`: it was shared with nothing to start it with
   * (no subscription or Op Pass, e.g. one that ended before the upload went), or by a host already keeping as many
   * missions as the server allows, so the server never took it. Runs once per mission inside the
   * upload's write: make it personal again (see `unshareMission`). Its rows aren't restored, and it has one problem, on
   * the mission.
   */
  onNotShared?(tx: AppDbTx, missionId: string): Promise<void>;
};

/** The server never took the mission: it goes back to being personal (`onNotShared`). */
const NOT_SHARED: readonly string[] = ['no_entitlement', 'mission_limit'];

/** Set-aside reasons whose edits are kept in a copy of their mission (`onEditedWhileLapsed`). */
const KEPT_IN_COPY = ['mission_not_running', 'not_covered', 'edited_while_lapsed'] as const;
export type KeptInCopy = (typeof KEPT_IN_COPY)[number];
const keptInCopy = (reason: string): reason is KeptInCopy => (KEPT_IN_COPY as readonly string[]).includes(reason);

/** Operations that weren't applied: set aside by the server, or in a batch it refused. Indexes are the transaction's. */
type Outcome = {
  setAside: { index: number; reason: string }[];
  refused: { start: number; end: number; index: number | null; code: string; detail: string }[];
  /** Missions the account is departing (`mission_departing`), with how: their operations are dropped (kept in the copy, if any). */
  departing: Map<string, MissionDeparting>;
};

/** Missions whose departure was already logged this session. */
const departureLogged = new Set<string>();

const UPLOAD_PATH = '/api/v1/sync/upload/';

/** The detail of a single change too large to upload (the server's 413 detail is about batches, not for the user). */
const TOO_LARGE = 'This change is bigger than one upload can be.';

/**
 * The PowerSync connector: a fresh sync pass from the API on every connect (a pass is never reused: the service
 * answers an expired one with a stream that just ends), and each local transaction uploaded as one batch.
 *
 * An upload the server refused (422) or set aside is not retried: its rows are recorded as problems, rows it created
 * from a file's originals are restored under new ids, and the transaction is completed. Anything else that fails
 * (offline, 5xx) throws, keeping the transaction queued for the SDK to retry. A mission the account is
 * departing (`422 mission_departing`) has its operations kept in its departure copy (`onMissionDeparting`) and dropped;
 * the rest of the batch is sent again.
 */
export function createConnector(hooks: ConnectorHooks): PowerSyncBackendConnector {
  async function send(db: AppDb, entries: CrudEntry[], offset: number, outcome: Outcome): Promise<void> {
    const operations = entries.map(toOperation);
    const { data, error, response } = await api.POST(UPLOAD_PATH, { body: { operations } });
    if (data) {
      for (const { index, reason } of data.set_aside) if (index >= 0 && index < entries.length) outcome.setAside.push({ index: offset + index, reason });
      return;
    }
    const failure = toFailure(error, response);
    const code = failure.kind === 'api' ? failure.code : failure.kind;
    if (response.status === 413 && entries.length === 1) {
      // One operation can't be split: refused like a 422, or it would block every upload after it.
      outcome.refused.push({ start: offset, end: offset + 1, index: offset, code: 'operation_too_large', detail: TOO_LARGE });
      return;
    }
    if (response.status === 413) {
      // Each half is applied on its own; a half still too large is halved again.
      const half = Math.ceil(entries.length / 2);
      await send(db, entries.slice(0, half), offset, outcome);
      await send(db, entries.slice(half), offset + half, outcome);
      return;
    }
    const index = failure.kind === 'api' ? indexOf(failure.data, entries.length) : null;
    if (response.status === 422 && code === 'mission_departing') {
      const mission = index === null ? '' : await missionIdIn(db, entries[index]);
      if (mission !== '' && hooks.onMissionDeparting) {
        // The batch was refused whole: the rest of it is sent again without the mission's operations.
        outcome.departing.set(mission, departingOf(failure.kind === 'api' ? failure.data : undefined));
        const others: boolean[] = [];
        for (const entry of entries) others.push((await missionIdIn(db, entry)) !== mission);
        for (let start = 0; start < entries.length; ) {
          if (!others[start]) {
            start += 1;
            continue;
          }
          let end = start;
          while (end < entries.length && others[end]) end += 1;
          await send(db, entries.slice(start, end), offset + start, outcome);
          start = end;
        }
        return;
      }
      if (!departureLogged.has(mission)) {
        departureLogged.add(mission);
        console.warn('[sync] upload kept: leaving mission', mission);
      }
      throw new Error('Upload kept: the mission is being left');
    }
    if (response.status === 422) {
      const detail = failure.kind === 'api' ? failure.detail : '';
      outcome.refused.push({ start: offset, end: offset + entries.length, index: index === null ? null : offset + index, code, detail });
      return;
    }
    throw new Error(`Upload failed: ${response.status} ${code}`);
  }

  return {
    async fetchCredentials() {
      if (!hooks.ownsFile()) return null;
      // Throws when offline: the SDK asks again later.
      const { data, error, response } = await api.POST('/api/v1/sync/token/');
      if (data) {
        hooks.onLimits(data.limits);
        const expiresAt = new Date(data.expires_at);
        hooks.onPass?.(expiresAt.getTime());
        return { endpoint: data.endpoint, token: data.token, expiresAt };
      }
      const failure = toFailure(error, response);
      const code = failure.kind === 'api' ? failure.code : failure.kind;
      if (response.status === 401) return null;
      if (response.status === 503 && code === 'sync_unavailable') {
        hooks.onUnavailable();
        return null;
      }
      throw new Error(`Sync pass failed: ${response.status} ${code}`);
    },

    async uploadData(database: CommonPowerSyncDatabase) {
      // Kept queued: it uploads once its own account is signed in again.
      if (!hooks.ownsFile()) throw new Error('Upload kept: the signed-in account does not own this file');
      const transaction = await database.getNextCrudTransaction();
      if (!transaction) return;
      // What the server owns (the members table, a mission's sharing settings) is never sent, even if written here.
      const crud = transaction.crud.filter(isUploadable);
      if (crud.length === 0) {
        await transaction.complete();
        return;
      }
      const db = fromPowerSync(database);
      const outcome: Outcome = { setAside: [], refused: [], departing: new Map() };
      await send(db, crud, 0, outcome);
      if (hooks.onEditedWhileLapsed && hooks.beforeEditedWhileLapsed && outcome.setAside.some((s) => keptInCopy(s.reason))) {
        await hooks.beforeEditedWhileLapsed().catch((error) => console.warn('[sync] before keeping lapsed edits', error));
      }

      // Problems and restores land together, before the transaction completes: if the app dies in between, the
      // transaction is sent again, refused again, and nothing is restored twice.
      const problems = await db.writeTransaction(async (tx) => {
        // A departing mission's operations aren't refused: they're dropped, kept in its departure copy.
        for (const [mission, departing] of outcome.departing) await hooks.onMissionDeparting!(tx, mission, departing);
        // Edits the server set aside as not counting are kept in a copy of their mission, made once per mission
        // before the transaction completes (the copy holds what the phone shows, those edits included).
        if (hooks.onEditedWhileLapsed) {
          const kept = new Map<string, KeptInCopy>();
          for (const { index, reason } of outcome.setAside) {
            if (!keptInCopy(reason)) continue;
            const mission = await missionIdIn(tx, crud[index]);
            if (mission && !kept.has(mission)) kept.set(mission, reason);
          }
          for (const [mission, reason] of kept) await hooks.onEditedWhileLapsed(tx, mission, reason);
        }
        // A mission the server never took goes back to being personal: one problem, on its first operation.
        const notShared = new Map<string, number>();
        if (hooks.onNotShared) {
          for (const { index, reason } of outcome.setAside) {
            if (!NOT_SHARED.includes(reason)) continue;
            const mission = await missionIdIn(tx, crud[index]);
            if (mission && !notShared.has(mission)) notShared.set(mission, index);
          }
          for (const mission of notShared.keys()) await hooks.onNotShared(tx, mission);
        }
        const unshared = new Set(outcome.setAside.filter((s) => NOT_SHARED.includes(s.reason) && hooks.onNotShared).map((s) => s.index));
        const notApplied = new Set<number>();
        const marked: { index: number; code: string; detail: string | null; missionId?: string; onMission?: string }[] = [];
        for (const { index, reason } of outcome.setAside) {
          notApplied.add(index);
          if (unshared.has(index) && ![...notShared.values()].includes(index)) continue;
          // Placed on the mission itself, so later uploads of the same mission replace it rather than add more.
          const onMission = unshared.has(index) ? [...notShared].find(([, i]) => i === index)?.[0] : undefined;
          marked.push({ index, code: reason, detail: null, ...(onMission ? { onMission } : {}) });
        }
        for (const { start, end, index, code, detail } of outcome.refused) {
          for (let i = start; i < end; i++) notApplied.add(i);
          // A refusal that names no operation is marked on every one it refused.
          const targets = index === null ? range(start, end) : [index];
          for (const i of targets) marked.push({ index: i, code, detail });
        }
        for (const [i, entry] of crud.entries()) if (!notApplied.has(i)) await tx.execute(`DELETE FROM ${Tables.syncProblems} WHERE id = ?`, [entry.id]);

        // A restored row (one that came from a file's originals) the server refused itself, or set aside, isn't restored
        // again: its problem says it's kept on this phone, and keeps the originals. A restored mission refused with its
        // rows is one problem, on the mission. A restored row refused only because it shared the batch (the refusal
        // named another) did nothing wrong: it comes back again from its originals, below, with no problem.
        const restoredOf = new Map<number, { missionId: string; restoredFrom: string; acknowledgedAt: number | null }>();
        for (const i of notApplied) {
          const entry = crud[i];
          if (entry.op !== UpdateType.PUT) continue;
          const row = await tx.getOptional<{ mission_id: string; restored_from: string; acknowledged_at: number | null }>(
            `SELECT mission_id, restored_from, acknowledged_at FROM ${Tables.syncRestoredRows} WHERE id = ?`,
            [entry.id],
          );
          if (row) restoredOf.set(i, { missionId: row.mission_id, restoredFrom: row.restored_from, acknowledgedAt: row.acknowledged_at });
        }
        // A restored mission refused in this batch, by its id: the index of its own PUT.
        const restoredMissions = new Map([...restoredOf.keys()].filter((i) => tableOf(crud[i]) === Tables.missions).map((i) => [crud[i].id, i]));
        const restoredRefused = new Map<number, (typeof marked)[number]>();
        for (const i of restoredOf.keys()) {
          const reason = marked.find((m) => m.index === i);
          if (!reason) continue;
          // A row of a restored mission refused with it: the mission is the one refused.
          const missionIndex = tableOf(crud[i]) === Tables.missions ? i : restoredMissions.get(missionOf(crud[i]) ?? '');
          const target = missionIndex ?? i;
          if (!restoredRefused.has(target)) restoredRefused.set(target, reason);
        }
        // Rows of a refused restored mission come back with it, when it's tried again: none is restored on its own.
        const refusedMissions = new Set([...restoredRefused.keys()].filter((i) => tableOf(crud[i]) === Tables.missions).map((i) => crud[i].id));
        const keptHidden = (i: number) => restoredRefused.has(i) || (tableOf(crud[i]) !== Tables.missions && refusedMissions.has(missionOf(crud[i]) ?? ''));
        const toMark: { index: number; code: string; detail: string | null; missionId?: string; onMission?: string; acknowledgedAt?: number | null }[] = marked.filter(
          ({ index }) => !restoredOf.has(index),
        );
        for (const [index, reason] of restoredRefused) {
          const entry = crud[index];
          const { missionId: fromMission, acknowledgedAt } = restoredOf.get(index)!;
          toMark.push({ index, code: RESTORE_REFUSED, detail: reason.detail, missionId: fromMission, acknowledgedAt });
          // Most likely a bug (the pre-check passed it, and so did the server's first look): tell us, with nothing of
          // what the row says.
          reportSuspect('[sync] a restored copy was refused again', { table: tableOf(entry), reason: reason.code });
        }

        const createdAt = Date.now();
        const recorded: SyncProblem[] = [];
        const appVersion = appVersionKey();
        for (const { index, code, detail, missionId, onMission, acknowledgedAt } of toMark) {
          const entry = crud[index];
          recorded.push({
            rowId: onMission ?? entry.id,
            table: onMission ? Tables.missions : tableOf(entry),
            missionId: onMission ?? missionId ?? (await missionIdIn(tx, entry)),
            code,
            field: null,
            detail,
            createdAt,
            ...(code === RESTORE_REFUSED ? { appVersion, acknowledgedAt: acknowledgedAt ?? null } : {}),
          });
        }
        await recordProblemsIn(tx, recorded);

        // Only rows this transaction created can come back from the originals: a PATCH or DELETE edits a row the
        // server has. A mission among them comes back whole (restoreOriginals restores its rows with it). An innocent
        // restored row comes back from its own original, and stops being recorded as restored: sent again (the app
        // killed before the transaction completed), it has no original and isn't restored twice.
        const toRestore: string[] = [];
        for (const i of [...notApplied].sort((a, b) => a - b)) {
          const entry = crud[i];
          // A mission made personal again already has its rows, as they were last.
          if (entry.op !== UpdateType.PUT || keptHidden(i) || unshared.has(i)) continue;
          const restoredRow = restoredOf.get(i);
          if (restoredRow) {
            await tx.execute(`DELETE FROM ${Tables.syncRestoredRows} WHERE id = ?`, [entry.id]);
            toRestore.push(restoredRow.restoredFrom);
            continue;
          }
          if (await tx.getOptional(`SELECT 1 FROM ${Tables.syncRestoredRows} WHERE restored_from = ?`, [entry.id])) continue;
          toRestore.push(entry.id);
        }
        await restoreOriginalsIn(tx, toRestore);
        return recorded;
      });
      await transaction.complete();
      if (outcome.departing.size > 0) hooks.onDeparted?.();
      if (problems.length > 0) hooks.onProblems(problems);
    },
  };
}

const range = (start: number, end: number) => Array.from({ length: end - start }, (_, i) => start + i);

const isRecord = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);

/** The refused operation's index from an error's `data`, when the server names one of the `count` sent. */
function indexOf(data: unknown, count: number): number | null {
  const index = isRecord(data) ? data.index : undefined;
  return Number.isInteger(index) && (index as number) >= 0 && (index as number) < count ? (index as number) : null;
}

/** How a `mission_departing` error's `data` says the account is departing: a known reason, the token, the copy choice. */
function departingOf(data: unknown): MissionDeparting {
  const d = isRecord(data) ? data : {};
  const reason = typeof d.reason === 'string' && DEPARTURE_REASONS.includes(d.reason) ? (d.reason as DepartureReason) : null;
  const token = typeof d.token === 'string' && d.token !== '' ? d.token : null;
  return { reason, token, keepCopy: d.keep_copy !== false };
}

/** The device table name of a queued change (`synced_map_items` → `map_items`). */
const tableOf = (entry: CrudEntry) => deviceTable(entry.table) ?? entry.table;

const READ_ONLY = new Set<string>(READ_ONLY_SYNCED_TABLES);

/** The server-owned columns of a queued change's table (none for most). */
const serverOwnedOf = (entry: CrudEntry): readonly string[] => SERVER_OWNED_COLUMNS[tableOf(entry) as SyncedTable] ?? [];

/** A queued change's data without the columns the server owns. */
function ownData(entry: CrudEntry): Record<string, unknown> | undefined {
  const owned = serverOwnedOf(entry);
  if (!entry.opData || owned.length === 0) return entry.opData;
  return Object.fromEntries(Object.entries(entry.opData).filter(([key]) => !owned.includes(key)));
}

/** Whether a queued change is sent: not one to a read-only table, nor an edit of server-owned columns only. */
function isUploadable(entry: CrudEntry): boolean {
  if (READ_ONLY.has(entry.table)) return false;
  if (entry.op !== UpdateType.PATCH) return true;
  const data = ownData(entry);
  return !data || Object.keys(data).length > 0;
}

/**
 * A queued change as the upload sends it (without server-owned columns). The SDK types a row's columns loosely; the server checks each one. A DELETE
 * sends its edit time, queued in its metadata (`deleteRows`), as `updated_at`; without one the server uses its clock.
 */
function toOperation(entry: CrudEntry): OperationRequest {
  const deletedAt = entry.op === UpdateType.DELETE ? editTimeOf(entry.metadata) : null;
  const data = deletedAt !== null ? { updated_at: deletedAt } : ownData(entry);
  return { op: entry.op, type: tableOf(entry), id: entry.id, ...(data ? { data } : {}) } as OperationRequest;
}

/** The integer `updated_at` of a queued change's metadata (JSON text); null when absent or malformed. */
function editTimeOf(metadata: string | undefined): number | null {
  if (!metadata) return null;
  try {
    const value: unknown = JSON.parse(metadata);
    const at = isRecord(value) ? value.updated_at : undefined;
    return Number.isInteger(at) ? (at as number) : null;
  } catch {
    return null;
  }
}

/** The mission a queued change is about, from what it sends. */
function missionOf(entry: CrudEntry): string | null {
  if (tableOf(entry) === Tables.missions) return entry.id;
  const missionId: unknown = entry.opData?.mission_id;
  return typeof missionId === 'string' ? missionId : null;
}

/** The mission a queued change belongs to: from what it sends or its previous values, else the row, else the row's original ('' when gone). */
async function missionIdIn(tx: AppDbTx, entry: CrudEntry): Promise<string> {
  const sent = missionOf(entry);
  if (sent) return sent;
  // A DELETE sends no mission: it's kept as the row's previous value.
  const previous: unknown = entry.previousValues?.mission_id;
  if (typeof previous === 'string') return previous;
  const table = tableOf(entry);
  for (const from of [table, `local_${table}`]) {
    const row = await tx.getOptional<{ mission_id: string }>(`SELECT mission_id FROM ${from} WHERE id = ?`, [entry.id]);
    if (row) return row.mission_id;
  }
  return '';
}
