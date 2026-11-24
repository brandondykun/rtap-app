import type { AppDb } from './app-db';
import type { CommandContext } from './command-context';
import { createSqlTestDb, type SqlTestDbOptions } from './sql-test-db';

/**
 * Fresh, empty database per call (SQLite through PowerSync's Node SDK; closed after each test). `synced` opens it with
 * the synced schema. Test use only.
 */
export function createTestDatabase(options?: SqlTestDbOptions): AppDb {
  return createSqlTestDb(options);
}

/** A command context on `db`, or on a fresh test database opened with these options. */
export function makeTestContext(dbOrOptions: AppDb | SqlTestDbOptions = {}): CommandContext {
  const db = 'execute' in dbOrOptions ? dbOrOptions : createTestDatabase(dbOrOptions);
  let t = 1_700_000_000_000;
  const synced = 'execute' in dbOrOptions ? false : (dbOrOptions.synced ?? false);
  return { db, actorId: () => 'device-test', now: () => (t += 1000), synced };
}
