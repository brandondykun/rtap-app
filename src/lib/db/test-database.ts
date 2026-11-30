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

/**
 * A command context on `db`, or on a fresh test database opened with these options. A synced one treats every mission
 * as shared unless `allShared: false`: most feature tests of a synced file are about shared missions.
 */
export function makeTestContext(dbOrOptions: AppDb | SqlTestDbOptions = {}): CommandContext {
  const db = 'execute' in dbOrOptions ? dbOrOptions : createTestDatabase({ allShared: dbOrOptions.synced, ...dbOrOptions });
  let t = 1_700_000_000_000;
  const synced = 'execute' in dbOrOptions ? false : (dbOrOptions.synced ?? false);
  return { db, actorId: () => 'device-test', now: () => (t += 1000), synced };
}

/** The upload queue's DELETEs, oldest first: their synced table, row id and metadata (as queued: JSON text). */
export async function queuedDeletes(db: AppDb): Promise<{ type: string; id: string; metadata: string | null }[]> {
  const rows = await db.getAll<{ data: string }>('SELECT data FROM ps_crud ORDER BY id');
  return rows
    .map((r) => JSON.parse(r.data) as { op: string; type: string; id: string; metadata?: string })
    .filter((e) => e.op === 'DELETE')
    .map((e) => ({ type: e.type, id: e.id, metadata: e.metadata ?? null }));
}
