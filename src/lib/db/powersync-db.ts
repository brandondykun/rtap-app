import type { AbstractPowerSyncDatabase } from '@powersync/common';
import { PowerSyncDatabase } from '@powersync/react-native';

import { type AppDb, fromPowerSync } from './app-db';
import { makeSchema } from './schema';

export type PowerSyncAppDb = { db: AppDb; powerSync: AbstractPowerSyncDatabase; close: () => Promise<void> };

/**
 * Opens one on-device database file (PowerSync over op-sqlite), with the synced schema when the file syncs. PowerSync
 * initialises in the background and queries wait for it. `app-database.ts` decides which file is open and whether it
 * syncs; this keeps no state.
 */
export function createPowerSyncAppDb(file: string, { synced }: { synced: boolean }): PowerSyncAppDb {
  const powerSync = new PowerSyncDatabase({ schema: makeSchema(synced), database: { dbFilename: file } });
  return { db: fromPowerSync(powerSync), powerSync, close: () => powerSync.close() };
}
