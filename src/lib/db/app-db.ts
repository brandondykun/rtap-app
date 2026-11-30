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
 * Adapts a PowerSync database (React Native in the app, Node in tests) to `AppDb`. `ready` is any setup every use waits
 * for first (a synced file's shared views); a setup that fails fails each use. Without one, uses start at once.
 */
export function fromPowerSync(db: AbstractPowerSyncDatabase, ready?: Promise<void>): AppDb {
  const direct = wrapContext(db);
  if (!ready) {
    return {
      ...direct,
      writeTransaction: (fn) => db.writeTransaction((tx) => fn(wrapContext(tx))),
      watch: <T>(sql: string, params: SqlParams, tables: readonly string[]) =>
        new Observable<T[]>((subscriber) => {
          const abort = new AbortController();
          watchOn<T>(db, sql, params, tables, subscriber, abort.signal);
          return () => abort.abort();
        }),
    };
  }
  return {
    getAll: async (sql, params) => {
      await ready;
      return direct.getAll(sql, params);
    },
    getOptional: async (sql, params) => {
      await ready;
      return direct.getOptional(sql, params);
    },
    execute: async (sql, params) => {
      await ready;
      return direct.execute(sql, params);
    },
    writeTransaction: async (fn) => {
      await ready;
      return db.writeTransaction((tx) => fn(wrapContext(tx)));
    },
    watch: <T>(sql: string, params: SqlParams, tables: readonly string[]) =>
      new Observable<T[]>((subscriber) => {
        const abort = new AbortController();
        ready.then(
          () => {
            if (abort.signal.aborted) return;
            watchOn<T>(db, sql, params, tables, subscriber, abort.signal);
          },
          (error: unknown) => subscriber.error(error),
        );
        return () => abort.abort();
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
