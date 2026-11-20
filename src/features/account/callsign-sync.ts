import { notifyInfo } from '@/features/feedback/feedback';
import { api } from '@/lib/api/client';
import { normalizeCallsign } from '@/lib/identity/callsign';
import type { components } from '@/lib/api/schema';
import { useAccount } from '@/stores/account';
import { useProfile } from '@/stores/profile';

import { request } from './request';

type User = components['schemas']['User'];

/** True while a PATCH is out: a second flush (or the success hook after the PATCH itself) never sends another. */
let flushing = false;

/** Counts the account's answers to a callsign PATCH, so a `me/` sent before one can tell its callsign is older. */
let flushed = 0;
export const callsignFlushCount = (): number => flushed;

/** The pending edit, if it was made on this account; one made on another account is dropped, never sent. */
function pendingFor(userId: string): string | null {
  const { pendingCallsign, setPendingCallsign } = useAccount.getState();
  if (pendingCallsign === null) return null;
  if (pendingCallsign.userId === userId) return pendingCallsign.value;
  setPendingCallsign(null);
  return null;
}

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
  const start = useAccount.getState().user;
  if (!start || pendingFor(start.id) === null) return;
  flushing = true;
  try {
    while (true) {
      const { user } = useAccount.getState();
      const sent = user ? pendingFor(user.id) : null;
      if (!user || sent === null) return;
      const result = await request(() => api.PATCH('/api/v1/me/', { body: { preferred_callsign: sent } }));
      const now = useAccount.getState();
      // Signed out, or in as someone else, while it was out: this answer is no longer for the person here.
      if (!now.user || now.user.id !== user.id) return;
      const rejected = 'failure' in result && result.failure.kind === 'api' && result.failure.status >= 400 && result.failure.status < 500 && result.failure.status !== 401 && result.failure.status !== 429;
      if ('data' in result) {
        flushed += 1;
        now.setUser(result.data);
      }
      if ('data' in result || rejected) {
        if (now.pendingCallsign?.value === sent) {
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
 * A pending phone edit made on this account wins (it is the latest deliberate choice) and is sent; else the account's
 * callsign, if any, becomes the phone's (with a toast when that changed a callsign the person had); else the phone's
 * fills an empty account. Never touches anything but the callsign. The phone side is done when it returns; sending to
 * the account is only started, never waited for, so a slow network can't hold up a sign-in.
 */
export async function reconcileCallsign(user: User): Promise<void> {
  const account = useAccount.getState();
  if (pendingFor(user.id) !== null) {
    void flushPendingCallsign();
    return;
  }
  const profile = useProfile.getState();
  const raw = user.preferred_callsign ?? '';
  if (raw.trim() !== '') {
    // Compared as the phone stores it, so "VIPER  1" on the account is the phone's "VIPER 1" (no toast every time).
    const theirs = normalizeCallsign(raw);
    if (theirs === null || profile.callsign === theirs) return;
    // The first-launch card is skipped by setCallsign marking the callsign as answered. First launch: no toast either.
    const firstLaunch = profile.callsign === null && !profile.callsignPrompted;
    if (!profile.setCallsign(theirs)) return;
    if (!firstLaunch) notifyInfo(`Callsign set to ${useProfile.getState().callsign} from your account`);
    return;
  }
  if (profile.callsign !== null) {
    account.setPendingCallsign({ userId: user.id, value: profile.callsign });
    void flushPendingCallsign();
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
    account.setPendingCallsign({ userId: account.user.id, value: useProfile.getState().callsign ?? '' });
    void flushPendingCallsign();
  }
  return true;
}
