import { useEffect } from 'react';

import { onRequestSucceeded } from '@/lib/api/client';
import { useSyncConnection } from '@/stores/sync-connection';

import { runPendingLiveDelete } from './sharing-switch';

/**
 * Runs a DELETE still owed (Share my location turned off while offline) as soon as the server looks reachable again,
 * with or without a map open: after any successful signed-in request and when the sync connection comes up. Mounted
 * once at the root. (An open map also retries on its own tick, and on the app coming back.)
 */
export function useLiveDeleteRetry(): void {
  useEffect(() => {
    const stopRequests = onRequestSucceeded(() => void runPendingLiveDelete());
    const stopSync = useSyncConnection.subscribe((state, prev) => {
      if (state.connected && !prev.connected) void runPendingLiveDelete();
    });
    return () => {
      stopRequests();
      stopSync();
    };
  }, []);
}
