import { open } from '@op-engineering/op-sqlite';
import type { AbstractPowerSyncDatabase } from '@powersync/common';
import { PowerSyncDatabase } from '@powersync/react-native';
import { File } from 'expo-file-system';
import { NativeModules } from 'react-native';

import { quietOffline } from '@/lib/sync/powersync-logger';

import { type AppDb, DbGate, fromPowerSync } from './app-db';
import { makeSchema } from './schema';
import { prepareSharedViews } from './shared-views';

/** `gate`: what its uses wait for; a schema change holds it (see `DbGate.hold`). */
export type PowerSyncAppDb = { db: AppDb; powerSync: AbstractPowerSyncDatabase; gate: DbGate; close: () => Promise<void> };

/**
 * Opens one on-device database file (PowerSync over op-sqlite), with the synced schema when the file syncs. PowerSync
 * initialises in the background and queries wait for it. `app-database.ts` decides which file is open and whether it
 * syncs; this keeps no state.
 */
export function createPowerSyncAppDb(file: string, { synced }: { synced: boolean }): PowerSyncAppDb {
  const powerSync = new PowerSyncDatabase({ schema: makeSchema(synced), database: { dbFilename: file }, logger: quietOffline() });
  const gate = new DbGate(prepareSharedViews(powerSync, synced));
  return { db: fromPowerSync(powerSync, gate), powerSync, gate, close: () => powerSync.close() };
}

/**
 * Deletes a closed database file from the phone (Fresh install) and returns whether it is gone. Found where PowerSync
 * opens it: op-sqlite's default place, or the older one its native helper names for files made before op-sqlite. SQLite
 * removes the -wal and -shm files when the last connection closes cleanly.
 */
export function deletePowerSyncDbFile(file: string): boolean {
  const helper = NativeModules.NativePowerSyncHelper as { resolveDefaultDatabaseLocation?: (name: string) => string | null } | undefined;
  const location = helper?.resolveDefaultDatabaseLocation?.(file) ?? undefined;
  const db = open({ name: file, ...(location ? { location } : {}) });
  const path = db.getDbPath();
  db.delete();
  return !new File(path.startsWith('file://') ? path : `file://${path}`).exists;
}
