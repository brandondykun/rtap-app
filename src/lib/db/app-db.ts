import type { AbstractPowerSyncDatabase, LockContext } from '@powersync/common';
import { Observable } from 'rxjs';

import { SYNCED_TABLE_NAMES, SYNCED_TABLES, type SyncedTable } from './sync-config';

export type SqlParams = readonly (string | number | null)[];

export type AppDbTx = {
  getAll<T>(sql: string, params?: SqlParams): Promise<T[]>;
  getOptional<T>(sql: string, params?: SqlParams): Promise<T | null>;
  execute(sql: string, params?: SqlParams): Promise<void>;
};

/**
 * The app's database, as SQL. Features use this, never PowerSync directly, so tests can run the same code on
 * SQLite in Node.
 */
export type AppDb = AppDbTx & {
  /** All writes inside run atomically; a throw rolls them back. */
  writeTransaction<R>(fn: (tx: AppDbTx) => Promise<R>): Promise<R>;
  /** Re-runs the query whenever any of `tables` changes; emits its rows (first emission at subscribe). */
  watch<T>(sql: string, params: SqlParams, tables: readonly string[]): Observable<T[]>;
};

/**
 * The tables a watch must hear from. PowerSync reports a write by the table that stores it, and once a file syncs the
 * plain names (`missions`) are views over the local table (reported as `missions`) and the synced one
 * (`synced_missions`), filtered by which missions are shared (`sync_copied_missions`): a watch of a shared table hears
 * all three.
 */
function watchedTables(tables: readonly string[]): string[] {
  const isShared = (table: string): table is SyncedTable => (SYNCED_TABLES as readonly string[]).includes(table);
  const all = tables.flatMap((table) => (isShared(table) ? [table, SYNCED_TABLE_NAMES[table], SYNC_COPIED_MISSIONS] : [table]));
  return [...new Set(all)];
}

const SYNC_COPIED_MISSIONS = 'sync_copied_missions';

function wrapContext(ctx: LockContext): AppDbTx {
  return {
    getAll: (sql, params = []) => ctx.getAll(sql, [...params]),
    getOptional: (sql, params = []) => ctx.getOptional(sql, [...params]),
    execute: async (sql, params = []) => {
      await ctx.execute(sql, [...params]);
    },
  };
}

/**
 * What every use of a file waits for: its setup (a synced file's shared views), then any change of its schema in
 * progress (`hold`). A setup that fails fails each use; a change that fails doesn't (it rejects to its caller).
 */
export class DbGate {
  private pending: Promise<void> | undefined;
  private holds = 0;

  constructor(ready?: Promise<void>) {
    this.pending = ready;
  }

  /** What a use must wait for now, if anything. */
  current(): Promise<void> | undefined {
    return this.pending;
  }

  /** Whether a change is in progress: a query that fails meanwhile may have met the file half changed. */
  get holding(): boolean {
    return this.holds > 0;
  }

  /**
   * Runs `work` (a schema change and what completes it) with every new use waiting until it is done. A watch whose
   * query fails meanwhile (PowerSync re-runs every watch the moment the schema changes, before `work` has finished)
   * starts again once it is done, instead of failing.
   */
  async hold<R>(work: () => Promise<R>): Promise<R> {
    this.holds++;
    const done = work();
    const settled = done.then(
      () => {},
      () => {},
    );
    const before = this.pending;
    this.pending = before ? Promise.all([before, settled]).then(() => {}) : settled;
    try {
      return await done;
    } finally {
      this.holds--;
    }
  }
}

/**
 * Adapts a PowerSync database (React Native in the app, Node in tests) to `AppDb`. Every use waits for `gate` first;
 * without anything to wait for, uses start at once.
 */
export function fromPowerSync(db: AbstractPowerSyncDatabase, gate: DbGate = new DbGate()): AppDb {
  const direct = wrapContext(db);
  const after = <R>(query: () => Promise<R>): Promise<R> => {
    const wait = gate.current();
    return wait ? wait.then(query) : query();
  };
  return {
    getAll: (sql, params) => after(() => direct.getAll(sql, params)),
    getOptional: (sql, params) => after(() => direct.getOptional(sql, params)),
    execute: (sql, params) => after(() => direct.execute(sql, params)),
    writeTransaction: (fn) => after(() => db.writeTransaction((tx) => fn(wrapContext(tx)))),
    watch: <T>(sql: string, params: SqlParams, tables: readonly string[]) =>
      new Observable<T[]>((subscriber) => {
        const outer = new AbortController();
        const start = () => {
          if (outer.signal.aborted) return;
          // One run of the watch; a failure while the gate holds ends it, and it starts again once the gate opens.
          const run = new AbortController();
          const stop = () => run.abort();
          outer.signal.addEventListener('abort', stop);
          watchOn<T>(db, sql, params, tables, {
            next: (rows) => subscriber.next(rows),
            error: (error) => {
              if (!gate.holding) return subscriber.error(error);
              run.abort();
              outer.signal.removeEventListener('abort', stop);
              void gate.current()?.then(start, (e: unknown) => subscriber.error(e));
            },
          }, run.signal);
        };
        const wait = gate.current();
        if (wait) wait.then(start, (error: unknown) => subscriber.error(error));
        else start();
        return () => outer.abort();
      }),
  };
}

/** Starts a PowerSync watch that feeds `subscriber` until `signal` aborts. */
function watchOn<T>(
  db: AbstractPowerSyncDatabase,
  sql: string,
  params: SqlParams,
  tables: readonly string[],
  subscriber: { next: (rows: T[]) => void; error: (error: unknown) => void },
  signal: AbortSignal,
): void {
  db.watch(
    sql,
    [...params],
    {
      onResult: (result) => subscriber.next((result.rows?._array ?? []) as T[]),
      onError: (error) => subscriber.error(error),
    },
    // Explicit tables: only writes to these re-run the query. No throttle: PowerSync's is trailing-only, so its
    // default 30 ms would delay every re-emission (a saved item would show its old values meanwhile). Changes
    // are still batched per committed write, so a bulk write re-runs the query once.
    { signal, tables: watchedTables(tables), throttleMs: 0 },
  );
}
