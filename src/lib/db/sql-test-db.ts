import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { PowerSyncDatabase } from '@powersync/node';

import { type AppDb, fromPowerSync } from './app-db';
import { makeSchema } from './schema';
import { prepareSharedViews } from './shared-views';

/**
 * `synced`: the synced schema, as the app opens a file that syncs. `allShared` (with `synced`): every mission counts as
 * shared, so every row syncs, as before personal missions stayed local; for tests of shared behaviour.
 */
export type SqlTestDbOptions = { synced?: boolean; allShared?: boolean };

/** One test database's file and the PowerSync instance open on it (replaced when the test reopens it). */
type TestFile = { dir: string; powerSync: PowerSyncDatabase; db: AppDb; allShared: boolean };

const open: TestFile[] = [];
// How tests reach the PowerSync instance behind an `AppDb` (to switch its schema, or reopen it).
const files = new WeakMap<AppDb, () => TestFile>();

function openPowerSync(dir: string, synced: boolean): PowerSyncDatabase {
  // One read worker, not the default five: opening workers is most of a test database's cost.
  return new PowerSyncDatabase({
    schema: makeSchema(synced),
    database: { dbFilename: 'test.db', dbLocation: dir, readWorkerCount: 1 },
  });
}

/**
 * Fresh, empty database per call: PowerSync's Node SDK (the same core extension as on device) on a file in a new
 * temp folder. A file, not `:memory:`, because the SDK reads and writes through separate connections. Opened on
 * first use, so tests that never touch it (most screens get a context by default) do not pay for it. `synced` opens it
 * with the synced schema, as the app does a file that syncs. Test use only; every database is closed after each test
 * (registered below).
 */
export function createSqlTestDb({ synced = false, allShared = false }: SqlTestDbOptions = {}): AppDb {
  let file: TestFile | null = null;
  const get = (): TestFile => {
    if (!file) {
      const dir = mkdtempSync(join(tmpdir(), 'rtap-db-'));
      const powerSync = openPowerSync(dir, synced);
      file = { dir, powerSync, db: fromPowerSync(powerSync, prepareSharedViews(powerSync, synced, { allShared })), allShared };
      open.push(file);
    }
    return file;
  };
  const db: AppDb = {
    getAll: (sql, params) => get().db.getAll(sql, params),
    getOptional: (sql, params) => get().db.getOptional(sql, params),
    execute: (sql, params) => get().db.execute(sql, params),
    writeTransaction: (fn) => get().db.writeTransaction(fn),
    watch: (sql, params, tables) => get().db.watch(sql, params, tables),
  };
  files.set(db, get);
  return db;
}

function fileOf(db: AppDb): TestFile {
  const get = files.get(db);
  if (!get) throw new Error('Not a database from createSqlTestDb');
  return get();
}

/** The PowerSync instance behind a `createSqlTestDb` database (opening it if it isn't yet). Test use only. */
export function sqlTestPowerSync(db: AppDb): PowerSyncDatabase {
  return fileOf(db).powerSync;
}

/** Closes a `createSqlTestDb` database and opens the same file again, as the app does on relaunch. Test use only. */
export async function reopenSqlTestDb(db: AppDb, { synced = false }: SqlTestDbOptions = {}): Promise<void> {
  const file = fileOf(db);
  await file.powerSync.close();
  file.powerSync = openPowerSync(file.dir, synced);
  file.db = fromPowerSync(file.powerSync, prepareSharedViews(file.powerSync, synced, { allShared: file.allShared }));
}

/** Closes every database `createSqlTestDb` opened (their worker threads keep Jest alive) and deletes the files. */
export async function closeSqlTestDbs(): Promise<void> {
  const all = open.splice(0);
  await Promise.all(
    all.map(async ({ powerSync, dir }) => {
      await powerSync.close();
      rmSync(dir, { recursive: true, force: true });
    }),
  );
}

// Only test code imports this module, so it cleans up after every test itself instead of each test file doing it.
if (typeof afterEach === 'function') afterEach(closeSqlTestDbs);
