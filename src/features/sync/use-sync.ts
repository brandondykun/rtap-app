import { useEffect } from 'react';
import { AppState } from 'react-native';

import { startSync, syncOnForeground } from './sync-controller';

/** Runs the sync controller while the app runs, and again on every return to the foreground. Mounted once at the root. */
export function useSync(): void {
  useEffect(() => {
    const stop = startSync();
    const sub = AppState.addEventListener('change', (state) => {
      if (state === 'active') void syncOnForeground();
    });
    return () => {
      sub.remove();
      stop();
    };
  }, []);
}
