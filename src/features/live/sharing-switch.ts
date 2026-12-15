import { request } from '@/features/account/request';
import { api } from '@/lib/api/client';
import type { ApiFailure } from '@/lib/api/errors';
import { reportSuspect } from '@/lib/monitoring/sentry';
import { useAccount } from '@/stores/account';
import { useLocationSharing } from '@/stores/location-sharing';

let inflight: Promise<void> | null = null;

/**
 * After a DELETE that may work later (no connection, a rate limit, a server error), an open map waits this long before
 * trying again: 2 s, 5 s, 10 s, then every 30 s.
 */
const RETRY_BACKOFF_MS = [2000, 5000, 10_000, 30_000];
let failures = 0;
let retryAtMs = 0;

/** Starts the backoff over: the next retry on the tick is due at once. */
export function resetLiveClearBackoff(): void {
  failures = 0;
  retryAtMs = 0;
}

/**
 * Whether a failed DELETE is settled anyway: 404 (not a member: nothing of this device is there), 503
 * `live_unavailable` (nothing is shared), a 401 (the session ended, and its positions with it) or any other refusal,
 * which a retry wouldn't change. No connection, a rate limit, a server error and a 403 `terms_needed` (the account
 * agrees, then it goes: the position must not be left showing) are tried again later.
 */
function settled(failure: ApiFailure): boolean {
  if (failure.kind !== 'api' || failure.status === 0 || failure.status === 429) return false;
  if (failure.code === 'terms_needed') return false;
  if (failure.status >= 500) return failure.status === 503 && failure.code === 'live_unavailable';
  if (failure.status !== 401 && failure.status !== 404) reportSuspect('[live] DELETE position refused', { status: failure.status, code: failure.code });
  return true;
}

/**
 * Runs the DELETEs this device still owes the server after sharing was turned off in a mission: clears its position in
 * each such mission, in turn, taking each off the list once done. Stops at the first that may work later (the backoff
 * applies). Only while signed in; one run at a time (a call while one is out waits for that one).
 */
export function runPendingLiveClears(): Promise<void> {
  if (inflight) return inflight;
  if (useLocationSharing.getState().liveClearPending.length === 0 || useAccount.getState().user === null) return Promise.resolve();
  inflight = (async () => {
    for (;;) {
      const missionId = useLocationSharing.getState().liveClearPending[0];
      if (missionId === undefined) break;
      const result = await request(() => api.DELETE('/api/v1/missions/{mission_id}/position/', { params: { path: { mission_id: missionId } } }));
      if (!('data' in result) && !settled(result.failure)) {
        retryAtMs = Date.now() + RETRY_BACKOFF_MS[Math.min(failures, RETRY_BACKOFF_MS.length - 1)];
        failures += 1;
        return;
      }
      useLocationSharing.getState().removeClearPending(missionId);
    }
    resetLiveClearBackoff();
  })().finally(() => {
    inflight = null;
  });
  return inflight;
}

/**
 * For an open map's 1 s tick: runs the owed DELETEs once the backoff after the last failure has passed. The back-online
 * signals (the app coming back, a request succeeding, sync connecting) call `runPendingLiveClears` directly instead.
 */
export function retryPendingLiveClearsWhenDue(): void {
  if (Date.now() < retryAtMs) return;
  void runPendingLiveClears();
}

/**
 * One mission's location sharing switch. Off also owes the server a DELETE of this device's position in that mission
 * (remembered across restarts until it succeeds); nothing is sent to that mission until it has. An open map's live
 * socket sends `stop` first, as soon as the switch changes. On acknowledges the newest owner's stop known
 * (`knownStop`, or one already seen), so the server takes positions again.
 */
export function setSharing(missionId: string, on: boolean, knownStop: string | null = null): void {
  useLocationSharing.getState().setMissionSharing(missionId, on, knownStop);
  // On with a DELETE still owed (off while offline) tries it again: the first position waits for it.
  if (!on) {
    useLocationSharing.getState().addClearPending(missionId);
    resetLiveClearBackoff();
  }
  void runPendingLiveClears();
}
