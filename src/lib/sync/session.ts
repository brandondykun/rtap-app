import type { AbstractPowerSyncDatabase, PowerSyncBackendConnector } from '@powersync/common';

import { getOpenDatabaseFile, getOpenPowerSync } from '@/lib/db/app-database';

/** The file connected to sync, and how to stop hearing its status. */
let connected: { powerSync: AbstractPowerSyncDatabase; stopListening: () => void; onConnection: (up: boolean) => void } | null = null;

/**
 * Connects the open file to sync through `connector`, when `file` is still the open file (else does nothing and
 * returns false). `onUploaded` is called each time a round of uploads ends; `onConnection` each time the connection
 * comes up or goes down (and with false on disconnect). Recorded before connecting, so a `disconnectSync()` made
 * meanwhile disconnects it.
 */
export async function connectOpenFile(
  file: string,
  connector: PowerSyncBackendConnector,
  onUploaded: () => void,
  onConnection: (up: boolean) => void = () => {},
): Promise<boolean> {
  if (getOpenDatabaseFile() !== file) return false;
  const powerSync = getOpenPowerSync();
  let uploading = false;
  let up = false;
  const stopListening = powerSync.registerListener({
    statusChanged: (status) => {
      if (uploading && !status.uploading) onUploaded();
      uploading = status.uploading;
      if (status.connected !== up) {
        up = status.connected;
        onConnection(up);
      }
    },
  });
  connected = { powerSync, stopListening, onConnection };
  await powerSync.connect(connector);
  return true;
}

/** Disconnects the file connected to sync, if any. Its rows and upload queue stay (never `disconnectAndClear`). */
export async function disconnectSync(): Promise<void> {
  const current = connected;
  if (!current) return;
  connected = null;
  current.stopListening();
  current.onConnection(false);
  await current.powerSync.disconnect();
}
