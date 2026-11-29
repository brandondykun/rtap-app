import { request } from '@/features/account/request';
import { api } from '@/lib/api/client';
import type { ApiFailure } from '@/lib/api/errors';
import { reportSuspect } from '@/lib/monitoring/sentry';
import { useAccount } from '@/stores/account';
import { useSettings } from '@/stores/settings';

let inflight: Promise<void> | null = null;

/**
 * After a DELETE that may work later (no connection, a rate limit, a server error), an open map waits this long before
 * trying again: 2 s, 5 s, 10 s, then every 30 s.
 */
const RETRY_BACKOFF_MS = [2000, 5000, 10_000, 30_000];
let failures = 0;
let retryAtMs = 0;

/** Starts the backoff over: the next retry on the tick is due at once. */
export function resetLiveDeleteBackoff(): void {
  failures = 0;
  retryAtMs = 0;
}

/**
 * Whether a failed DELETE is settled anyway: 503 `live_unavailable` (nothing is shared), a 401 (the session ended, and
 * its positions with it) or any other refusal, which a retry wouldn't change. No connection, a rate limit and a
 * server error are tried again later.
 */
function settled(failure: ApiFailure): boolean {
  if (failure.kind !== 'api' || failure.status === 0 || failure.status === 429) return false;
  if (failure.status >= 500) return failure.status === 503 && failure.code === 'live_unavailable';
  if (failure.status !== 401) reportSuspect('[live] DELETE position refused', { status: failure.status, code: failure.code });
  return true;
}

/**
 * Runs the DELETE this phone still owes the server after Share my location was turned off: clears its position in
 * every mission, then the flag. Only while signed in; one at a time (a call while one is out waits for that one).
 */
export function runPendingLiveDelete(): Promise<void> {
  if (inflight) return inflight;
  if (!useSettings.getState().liveDeletePending || useAccount.getState().user === null) return Promise.resolve();
  inflight = (async () => {
    const result = await request(() => api.DELETE('/api/v1/live/position/'));
    if ('data' in result || settled(result.failure)) {
      useSettings.getState().setLiveDeletePending(false);
      resetLiveDeleteBackoff();
      return;
    }
    retryAtMs = Date.now() + RETRY_BACKOFF_MS[Math.min(failures, RETRY_BACKOFF_MS.length - 1)];
    failures += 1;
  })().finally(() => {
    inflight = null;
  });
  return inflight;
}

/**
 * For an open map's 1 s tick: runs the owed DELETE once the backoff after its last failure has passed. The back-online
 * signals (the app coming back, a request succeeding, sync connecting) call `runPendingLiveDelete` directly instead.
 */
export function retryPendingLiveDeleteWhenDue(): void {
  if (Date.now() < retryAtMs) return;
  void runPendingLiveDelete();
}

/**
 * The Share my location switch. Off also owes the server a DELETE (remembered across restarts until it succeeds);
 * nothing is sent until it has. An open map's live socket sends `stop` first, as soon as the setting changes.
 */
export function setSharing(on: boolean): void {
  useSettings.getState().setShareLocation(on);
  // On with a DELETE still owed (off while offline) tries it again: the first position waits for it.
  if (!on) {
    useSettings.getState().setLiveDeletePending(true);
    resetLiveDeleteBackoff();
  }
  void runPendingLiveDelete();
}
