import { notifyInfo } from '@/features/feedback/feedback';
import { CALLSIGN_REQUIRED } from '@/features/sharing/api';
import { api } from '@/lib/api/client';
import { CALLSIGN_RULE, normalizeCallsign } from '@/lib/identity/callsign';
import type { components } from '@/lib/api/schema';
import { useAccount } from '@/stores/account';
import { openAccount, usePhoneAccounts } from '@/stores/phone-accounts';
import { useProfile } from '@/stores/profile';

import { request } from './request';

type User = components['schemas']['User'];

/** True while a PATCH is out: a second flush (or the success hook after the PATCH itself) never sends another. */
let flushing = false;

/** Counts the account's answers to a callsign PATCH, so a `me/` sent before one can tell its callsign is older. */
let flushed = 0;
export const callsignFlushCount = (): number => flushed;

/** This account's unsent edit, if it has one. Other accounts' edits wait for their own sign-ins. */
function pendingFor(userId: string): string | null {
  return useAccount.getState().pendingCallsigns[userId] ?? null;
}

/**
 * Sends the pending callsign edit to the account, if there is one and someone is signed in. Safe to call from
 * anywhere, any number of times: one PATCH at a time, and an edit made while it is out is sent right after.
 *  - Success: the account's answer replaces the stored user; the pending value is cleared unless a newer edit came.
 *  - Offline, a server error or a 403 `terms_needed`: it stays pending for the next success or foreground (or Agree).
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
      // A 403 `terms_needed` isn't a refusal of the value: it goes once the account has agreed.
      const rejected =
        'failure' in result &&
        result.failure.kind === 'api' &&
        result.failure.status >= 400 &&
        result.failure.status < 500 &&
        result.failure.status !== 401 &&
        result.failure.status !== 429 &&
        result.failure.code !== 'terms_needed';
      if ('data' in result) {
        flushed += 1;
        now.setUser(result.data);
      }
      if ('data' in result || rejected) {
        if (pendingFor(user.id) === sent) {
          now.setPendingCallsign(user.id, null);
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
 * callsign, if any, becomes the phone's (with a toast when that changed a callsign the person had, unless `quiet`:
 * after a sign-in that switched accounts the switch note already says whose name is showing); else the phone's fills
 * an empty account. Never touches anything but the callsign. The phone side is done when it returns; sending to the
 * account is only started, never waited for, so a slow network can't hold up a sign-in.
 */
export async function reconcileCallsign(user: User, opts: { quiet?: boolean } = {}): Promise<void> {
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
    const callsign = useProfile.getState().callsign ?? '';
    if (!firstLaunch && !opts.quiet) notifyInfo(`Callsign set to ${callsign} from your account`, { emphasis: callsign });
    return;
  }
  if (profile.callsign !== null) {
    account.setPendingCallsign(user.id, profile.callsign);
    void flushPendingCallsign();
  }
}

/** Whether `raw` would leave the callsign empty while signed in, which isn't allowed: the team must see who you are. */
const emptyWhileSignedIn = (raw: string, signedIn: boolean) => signedIn && raw.trim() === '';

/** What a callsign field says when `raw` can't be saved: signed in and empty, that one is needed; else the rule. */
export function callsignRefusal(raw: string, signedIn: boolean): string {
  return emptyWhileSignedIn(raw, signedIn) ? CALLSIGN_REQUIRED : CALLSIGN_RULE;
}

/**
 * Saves a callsign the person typed: the phone at once (normalized, empty clears it, false and nothing changed when
 * invalid). Signed in, it can't be emptied (false, nothing changed). It is the open account's: signed in, it goes to the
 * account (sent now, or kept pending when offline); signed out, it waits as that account's edit for its next sign-in.
 * With no account on the phone it is the phone's only.
 */
export function saveCallsign(raw: string): boolean {
  if (emptyWhileSignedIn(raw, useAccount.getState().user !== null)) return false;
  if (!useProfile.getState().setCallsign(raw)) return false;
  const account = useAccount.getState();
  const owner = account.user?.id ?? openAccount(usePhoneAccounts.getState())?.userId;
  if (owner) {
    account.setPendingCallsign(owner, useProfile.getState().callsign ?? '');
    void flushPendingCallsign();
  }
  return true;
}
