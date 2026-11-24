import type { AbstractPowerSyncDatabase, PowerSyncBackendConnector } from '@powersync/common';

import { getOpenDatabaseFile, getOpenPowerSync } from '@/lib/db/app-database';

/** The file connected to sync, and how to stop hearing its status. */
let connected: { powerSync: AbstractPowerSyncDatabase; stopListening: () => void } | null = null;

/**
 * Connects the open file to sync through `connector`, when `file` is still the open file (else does nothing and
 * returns false). `onUploaded` is called each time a round of uploads ends. Recorded before connecting, so a
 * `disconnectSync()` made meanwhile disconnects it.
 */
export async function connectOpenFile(file: string, connector: PowerSyncBackendConnector, onUploaded: () => void): Promise<boolean> {
  if (getOpenDatabaseFile() !== file) return false;
  const powerSync = getOpenPowerSync();
  let uploading = false;
  const stopListening = powerSync.registerListener({
    statusChanged: (status) => {
      if (uploading && !status.uploading) onUploaded();
      uploading = status.uploading;
    },
  });
  connected = { powerSync, stopListening };
  await powerSync.connect(connector);
  return true;
}

/** Disconnects the file connected to sync, if any. Its rows and upload queue stay (never `disconnectAndClear`). */
export async function disconnectSync(): Promise<void> {
  const current = connected;
  if (!current) return;
  connected = null;
  current.stopListening();
  await current.powerSync.disconnect();
}
