import { useEffect, useState } from 'react';
import { distinctUntilChanged, map, type Observable } from 'rxjs';

import { useRememberedObservable } from '@/hooks/use-observable';
import type { AppDb } from '@/lib/db/app-db';
import { useCommandContext } from '@/lib/db/command-context-provider';
import { Tables } from '@/lib/db/schema';
import { useSyncConnection } from '@/stores/sync-connection';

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
  planSeats?: number | null;
  passSeats?: number | null;
  passUntil?: number | null;
};

/** Whether it runs at `now`, or why not: `stopped` is past `runsUntil` (idle, or the host's plan ended). */
export type RunState = 'not_started' | 'ended' | 'stopped' | 'running';

export const NOT_STARTED: MissionRun = { startedAt: null, endedAt: null, runsUntil: null };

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

/**
 * `clockStopsCount` false (see `useClockStopsCount`): sync may not have brought the latest `runsUntil` yet (a renewal
 * moves it on), so passing it alone doesn't count as stopped. A Stop sharing (`endedAt`) always counts.
 */
export function runState(run: MissionRun, now: number, clockStopsCount = true): RunState {
  if (run.startedAt === null) return 'not_started';
  if (run.endedAt !== null) return 'ended';
  if (run.runsUntil === null) return 'stopped';
  if (now >= run.runsUntil) return clockStopsCount ? 'stopped' : 'running';
  return 'running';
}

/** How long, back in the foreground (or launched), a mission past its `runsUntil` waits for sync to catch up. */
export const CLOCK_STOP_WAIT_MS = 20_000;

/**
 * Whether a mission passing its `runsUntil` counts as stopped yet: once sync has caught up (a download finished since
 * it connected), or CLOCK_STOP_WAIT_MS after coming to the foreground if it can't (offline). Until then what's synced
 * may be old: after a while away, a `runsUntil` already moved on by a renewal would read as stopped, and a member's map
 * would turn view only and back.
 */
export function useClockStopsCount(): boolean {
  const caughtUp = useSyncConnection((s) => s.caughtUp);
  const waitingSince = useSyncConnection((s) => s.waitingSince);
  // The `waitingSince` whose wait ran out.
  const [waited, setWaited] = useState<number | null>(null);
  useEffect(() => {
    if (caughtUp) return;
    const timer = setTimeout(() => setWaited(waitingSince), Math.max(0, waitingSince + CLOCK_STOP_WAIT_MS - Date.now()));
    return () => clearTimeout(timer);
  }, [caughtUp, waitingSince]);
  return caughtUp || waited === waitingSince;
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
  started_at: string | null;
  ended_at: string | null;
  runs_until: string | null;
  plan_seats?: number | null;
  pass_seats?: number | null;
  pass_until?: string | null;
};
const COLUMNS = 'id, started_at, ended_at, runs_until, plan_seats, pass_seats, pass_until';

const runOf = (r: Row): MissionRun => ({
  startedAt: parseServerTime(r.started_at),
  endedAt: parseServerTime(r.ended_at),
  runsUntil: parseServerTime(r.runs_until),
  planSeats: r.plan_seats ?? null,
  passSeats: r.pass_seats ?? null,
  passUntil: parseServerTime(r.pass_until),
});

const sameRun = (a: MissionRun, b: MissionRun) =>
  a.startedAt === b.startedAt &&
  a.endedAt === b.endedAt &&
  a.runsUntil === b.runsUntil &&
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
  const ctx = useCommandContext();
  const run = useRememberedObservable<MissionRun | null>(ctx.db, `mission-run:${missionId}`, () => observeMissionRun(ctx.db, missionId), null, [ctx, missionId]);
  const now = useNowAcross([run?.runsUntil ?? null]);
  const clockStopsCount = useClockStopsCount();
  return run ? runState(run, now, clockStopsCount) : null;
}

/** Whether a mission runs now (see `useMissionRunState`); null until read. */
export function useMissionRunning(missionId: string): boolean | null {
  const state = useMissionRunState(missionId);
  return state === null ? null : state === 'running';
}
