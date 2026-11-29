import { useEffect } from 'react';
import { AppState } from 'react-native';

import { onRequestSucceeded } from '@/lib/api/client';

import { flushPendingCallsign } from './callsign-sync';

/**
 * Sends a callsign edit made offline once the server is reachable: after any successful signed-in request (the flush's
 * own PATCH is ignored by its guard) and whenever the app comes to the foreground. Mounted once at the root.
 */
export function useCallsignFlush(): void {
  useEffect(() => {
    const stopRequests = onRequestSucceeded(() => void flushPendingCallsign());
    const sub = AppState.addEventListener('change', (state) => {
      if (state === 'active') void flushPendingCallsign();
    });
    void flushPendingCallsign();
    return () => {
      stopRequests();
      sub.remove();
    };
  }, []);
}
