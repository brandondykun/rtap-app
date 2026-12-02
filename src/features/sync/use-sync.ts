import { useEffect } from 'react';
import { AppState } from 'react-native';

import { useSyncConnection } from '@/stores/sync-connection';

import { startSync, syncOnBackground, syncOnForeground } from './sync-controller';

/**
 * Runs the sync controller while the app runs: disconnected in the background, and run again on every return to the
 * foreground. Mounted once at the root.
 */
export function useSync(): void {
  useEffect(() => {
    const stop = startSync();
    const sub = AppState.addEventListener('change', (state) => {
      if (state === 'active') {
        // What's synced may be out of date until it catches up (see useClockStopsCount).
        useSyncConnection.setState({ waitingSince: Date.now() });
        void syncOnForeground();
      }
      // Not on `inactive` (iOS's app switcher or Control Center): only once the app is really away.
      else if (state === 'background') void syncOnBackground();
    });
    return () => {
      sub.remove();
      stop();
    };
  }, []);
}
