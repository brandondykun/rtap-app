import { useEffect, useState } from 'react';
import { distinctUntilChanged, map, type Observable } from 'rxjs';

import { useRememberedObservable } from '@/hooks/use-observable';
import type { AppDb } from '@/lib/db/app-db';
import { useCommandContext } from '@/lib/db/command-context-provider';
import { Tables } from '@/lib/db/schema';

/**
 * Whether a shared mission runs, from the fields the server syncs with it: started (`startedAt`), not ended
 * (`endedAt`), and before `runsUntil` (when it stops on its own: unused for a day, or its host's plan ending). The
 * server decides with the same fields, so the phone needs no asking: a Start, End or plan change arrives through sync,
 * and the moment `runsUntil` passes is a timer here.
 */
/** Its run fields, and its seats' (see `seatsAt`). */
export type MissionRun = {
  startedAt: number | null;
  endedAt: number | null;
  runsUntil: number | null;
  /** When the owner last stopped everyone's location sharing; null if never. */
  locationStoppedAt: number | null;
  /** When the mission was created (ms); per-mission location sharing defaults by it (`sharingOn`). */
  createdAt?: number | null;
  planSeats?: number | null;
  passSeats?: number | null;
  passUntil?: number | null;
};

/** Whether it runs at `now`, or why not: `stopped` is past `runsUntil` (idle, or the host's plan ended). */
export type RunState = 'not_started' | 'ended' | 'stopped' | 'running';

export const NOT_STARTED: MissionRun = { startedAt: null, endedAt: null, runsUntil: null, locationStoppedAt: null };

/**
 * A synced timestamp (ISO text, as PowerSync sends Postgres times) as ms, or null. Normalised first: a space for the
 * `T`, and at most 3 fractional digits, which every JS engine parses.
 */
export function parseServerTime(text: string | null | undefined): number | null {
  if (!text) return null;
  const iso = text
    .trim()
    .replace(' ', 'T')
    .replace(/(\.\d{3})\d+/, '$1');
  const ms = Date.parse(/(Z|[+-]\d\d:?\d\d)$/.test(iso) ? iso : `${iso}Z`);
  return Number.isNaN(ms) ? null : ms;
}

export function runState(run: Pick<MissionRun, 'startedAt' | 'endedAt' | 'runsUntil'>, now: number): RunState {
  if (run.startedAt === null) return 'not_started';
  if (run.endedAt !== null) return 'ended';
  if (run.runsUntil === null || now >= run.runsUntil) return 'stopped';
  return 'running';
}

/**
 * Its seats at `now`: the larger of its host's plan's and, until `passUntil`, its Op Pass's; null when neither applies
 * (never started, or nothing covers it).
 */
export function seatsAt(run: MissionRun, now: number): number | null {
  const pass = run.passSeats != null && run.passUntil != null && now < run.passUntil ? run.passSeats : null;
  const plan = run.planSeats ?? null;
  return plan === null && pass === null ? null : Math.max(plan ?? 0, pass ?? 0);
}

type Row = {
  id: string;
  created_at?: number | null;
  started_at: string | null;
  ended_at: string | null;
  runs_until: string | null;
  location_stopped_at: string | null;
  plan_seats?: number | null;
  pass_seats?: number | null;
  pass_until?: string | null;
};
const COLUMNS = 'id, created_at, started_at, ended_at, runs_until, location_stopped_at, plan_seats, pass_seats, pass_until';

const runOf = (r: Row): MissionRun => ({
  startedAt: parseServerTime(r.started_at),
  endedAt: parseServerTime(r.ended_at),
  runsUntil: parseServerTime(r.runs_until),
  locationStoppedAt: parseServerTime(r.location_stopped_at),
  createdAt: typeof r.created_at === 'number' ? r.created_at : null,
  planSeats: r.plan_seats ?? null,
  passSeats: r.pass_seats ?? null,
  passUntil: parseServerTime(r.pass_until),
});

const sameRun = (a: MissionRun, b: MissionRun) =>
  a.startedAt === b.startedAt &&
  a.endedAt === b.endedAt &&
  a.runsUntil === b.runsUntil &&
  a.locationStoppedAt === b.locationStoppedAt &&
  (a.createdAt ?? null) === (b.createdAt ?? null) &&
  (a.planSeats ?? null) === (b.planSeats ?? null) &&
  (a.passSeats ?? null) === (b.passSeats ?? null) &&
  (a.passUntil ?? null) === (b.passUntil ?? null);

/** One mission's run fields, live (as sync changes them). A personal mission, or one not on the phone, never started. */
export function observeMissionRun(db: AppDb, missionId: string): Observable<MissionRun> {
  return db
    .watch<Row>(`SELECT ${COLUMNS} FROM ${Tables.missions} WHERE id = ?`, [missionId], [Tables.missions])
    .pipe(
      map((rows) => (rows[0] ? runOf(rows[0]) : NOT_STARTED)),
      distinctUntilChanged(sameRun),
    );
}

/** Every mission's run fields, by id, from one query (for the Missions list), live. */
export function observeMissionRuns(db: AppDb): Observable<ReadonlyMap<string, MissionRun>> {
  return db
    .watch<Row>(`SELECT ${COLUMNS} FROM ${Tables.missions} WHERE started_at IS NOT NULL ORDER BY id`, [], [Tables.missions])
    .pipe(
      map((rows): ReadonlyMap<string, MissionRun> => new Map(rows.map((r) => [r.id, runOf(r)]))),
      distinctUntilChanged((a, b) => a.size === b.size && [...a].every(([id, run]) => !!b.get(id) && sameRun(run, b.get(id)!))),
    );
}

/** setTimeout's longest delay (about 24 days); a later end re-arms when it fires. */
const MAX_TIMER_MS = 2 ** 31 - 1;

/**
 * The time now, moving on by itself to the next of `boundaries` still ahead (each a `runsUntil`), so a mission that
 * stops on its own reads as stopped at that moment. No timer while none is ahead.
 */
export function useNowAcross(boundaries: readonly (number | null)[]): number {
  const [now, setNow] = useState(Date.now);
  const next = boundaries.filter((b): b is number => b !== null && b > now).reduce((a, b) => Math.min(a, b), Infinity);
  useEffect(() => {
    if (next === Infinity) return;
    const timer = setTimeout(() => setNow(Date.now()), Math.min(MAX_TIMER_MS, Math.max(0, next - Date.now()) + 1));
    return () => clearTimeout(timer);
  }, [next]);
  return now;
}

/**
 * A mission's run state, live: follows sync, and turns to `stopped` by itself when `runsUntil` passes. Null until it has
 * been read (never a guess that changes a moment later); opened again, it starts from the last state read.
 */
export function useMissionRunState(missionId: string): RunState | null {
  return useMissionRun(missionId)?.state ?? null;
}

/**
 * A mission's run fields and state, live, with the time they were read at (it moves on when `runsUntil` or the Op
 * Pass's seats end): for when it started, and its seats (`seatsAt`). Null until read.
 */
export function useMissionRun(missionId: string): { run: MissionRun; state: RunState; now: number } | null {
  const ctx = useCommandContext();
  const run = useRememberedObservable<MissionRun | null>(ctx.db, `mission-run:${missionId}`, () => observeMissionRun(ctx.db, missionId), null, [ctx, missionId]);
  const now = useNowAcross([run?.runsUntil ?? null, run?.passUntil ?? null]);
  return run ? { run, state: runState(run, now), now } : null;
}

/** Whether a mission runs now (see `useMissionRunState`); null until read. */
export function useMissionRunning(missionId: string): boolean | null {
  const state = useMissionRunState(missionId);
  return state === null ? null : state === 'running';
}
