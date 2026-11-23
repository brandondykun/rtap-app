import { PowerSyncDatabase } from '@powersync/react-native';

import { type AppDb, fromPowerSync } from './app-db';
import { appSchema } from './schema';

/**
 * Opens one on-device database file (PowerSync over op-sqlite, local-only tables). PowerSync initialises in the
 * background and queries wait for it. `app-database.ts` decides which file is open; this keeps no state.
 */
export function createPowerSyncAppDb(file: string): { db: AppDb; close: () => Promise<void> } {
  const powerSync = new PowerSyncDatabase({ schema: appSchema, database: { dbFilename: file } });
  return { db: fromPowerSync(powerSync), close: () => powerSync.close() };
}
