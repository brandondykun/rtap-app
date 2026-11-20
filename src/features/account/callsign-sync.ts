import { notifyInfo } from '@/features/feedback/feedback';
import { api } from '@/lib/api/client';
import type { components } from '@/lib/api/schema';
import { useAccount } from '@/stores/account';
import { useProfile } from '@/stores/profile';

import { request } from './request';

type User = components['schemas']['User'];

/** True while a PATCH is out: a second flush (or the success hook after the PATCH itself) never sends another. */
let flushing = false;

/**
 * Sends the pending callsign edit to the account, if there is one and someone is signed in. Safe to call from
 * anywhere, any number of times: one PATCH at a time, and an edit made while it is out is sent right after.
 *  - Success: the account's answer replaces the stored user; the pending value is cleared unless a newer edit came.
 *  - Offline or a server error: it stays pending for the next success or foreground.
 *  - A 4xx (the account refused it): the pending value is dropped rather than retried forever. The phone keeps the
 *    callsign it was given; nothing is shown (a bad value can't normally reach here, the phone checks it first).
 */
export async function flushPendingCallsign(): Promise<void> {
  if (flushing) return;
  const start = useAccount.getState();
  if (!start.user || start.pendingCallsign === null) return;
  flushing = true;
  try {
    while (true) {
      const { user, pendingCallsign: sent } = useAccount.getState();
      if (!user || sent === null) return;
      const result = await request(() => api.PATCH('/api/v1/me/', { body: { preferred_callsign: sent } }));
      const now = useAccount.getState();
      // Signed out, or in as someone else, while it was out: this answer is no longer for the person here.
      if (!now.user || now.user.id !== user.id) return;
      const rejected = 'failure' in result && result.failure.kind === 'api' && result.failure.status >= 400 && result.failure.status < 500 && result.failure.status !== 401 && result.failure.status !== 429;
      if ('data' in result) now.setUser(result.data);
      if ('data' in result || rejected) {
        if (now.pendingCallsign === sent) {
          now.setPendingCallsign(null);
          return;
        }
        continue; // a newer edit arrived while this one was out
      }
      return;
    }
  } finally {
    flushing = false;
  }
}

/**
 * Brings the phone's callsign and the account's into step after a sign-in, restore, reset, confirm or `me/` refresh.
 * A pending phone edit wins (it is the latest deliberate choice) and is sent; else the account's callsign, if any,
 * becomes the phone's (with a toast when that changed a callsign the person had); else the phone's fills an empty
 * account. Never touches anything but the callsign.
 */
export async function reconcileCallsign(user: User): Promise<void> {
  const account = useAccount.getState();
  if (account.pendingCallsign !== null) return flushPendingCallsign();
  const profile = useProfile.getState();
  const theirs = user.preferred_callsign ?? '';
  if (theirs !== '') {
    if (profile.callsign === theirs) return;
    // The first-launch card is skipped by setCallsign marking the callsign as answered. First launch: no toast either.
    const firstLaunch = profile.callsign === null && !profile.callsignPrompted;
    if (!profile.setCallsign(theirs)) return;
    if (!firstLaunch) notifyInfo(`Callsign set to ${useProfile.getState().callsign} from your account`);
    return;
  }
  if (profile.callsign !== null) {
    account.setPendingCallsign(profile.callsign);
    return flushPendingCallsign();
  }
}

/**
 * Saves a callsign the person typed: the phone at once (normalized, empty clears it, false and nothing changed when
 * invalid). Signed in, it also goes to the account: sent now, or kept pending when offline.
 */
export function saveCallsign(raw: string): boolean {
  if (!useProfile.getState().setCallsign(raw)) return false;
  const account = useAccount.getState();
  if (account.user) {
    account.setPendingCallsign(useProfile.getState().callsign ?? '');
    void flushPendingCallsign();
  }
  return true;
}
