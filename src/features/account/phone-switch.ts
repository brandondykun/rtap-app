import { logout } from '@/lib/api/client';
import type { components } from '@/lib/api/schema';
import { getOpenDatabaseFile, switchAppDatabase } from '@/lib/db/app-database';
import { normalizeCallsign } from '@/lib/identity/callsign';
import { useAccount } from '@/stores/account';
import { useDraft } from '@/stores/draft';
import { useGpsAverage } from '@/stores/gps-average';
import { useInteraction } from '@/stores/interaction';
import { useManualEntry } from '@/stores/manual-entry';
import { useMeasure } from '@/stores/measure';
import { useMenu } from '@/stores/menu';
import { accountName, openAccount, usePhoneAccounts, type PhoneAccount } from '@/stores/phone-accounts';
import { usePlacing } from '@/stores/placing';
import { useProfile } from '@/stores/profile';
import { useQuickPlot } from '@/stores/quick-plot';

type AuthResponse = components['schemas']['AuthResponse'];

/** Shown when an account's missions file can't be opened on sign-in. */
export const ACCOUNT_FILE_FAILED = "Couldn't open this account's missions on this phone. Try again.";

/** The account's missions file couldn't be opened: nothing switched. */
export class AccountFileError extends Error {
  constructor(cause: unknown) {
    super(ACCOUNT_FILE_FAILED, { cause });
    this.name = 'AccountFileError';
  }
}

/** Forgets everything in memory that points at the old file's missions or items: selection, drafts, tools, menus. */
export function clearMissionState(): void {
  useInteraction.getState().reset();
  usePlacing.getState().stop();
  useMeasure.getState().stopMeasure();
  useDraft.getState().clear();
  useQuickPlot.getState().close();
  useManualEntry.getState().close();
  useGpsAverage.getState().stop();
  useMenu.getState().closeMenu();
}

/** A callsign as the phone holds it: normalized, null for none (one the phone can't hold is compared as it is). */
const asOnPhone = (raw: string): string | null => (raw.trim() === '' ? null : (normalizeCallsign(raw) ?? raw));

/** Puts the phone's callsign on the open account's entry, when it differs. */
function writeToOpenEntry(callsign: string | null): void {
  const phone = usePhoneAccounts.getState();
  const open = openAccount(phone);
  if (open && asOnPhone(open.callsign) !== callsign) phone.setAccountCallsign(open.userId, callsign ?? '');
}

/**
 * The phone's callsign becomes the incoming account's, or none when it has none. The first-launch callsign card stays
 * answered. A callsign the phone can't hold clears it rather than leave the outgoing account's showing.
 */
function showCallsignOf(account: PhoneAccount): void {
  const profile = useProfile.getState();
  // A server callsign the phone can't hold is cleared on switch, and the entry is deliberately overwritten with that.
  if (profile.callsign === asOnPhone(account.callsign)) return;
  if (!profile.setCallsign(account.callsign)) profile.setCallsign('');
}

let stopFollowing: (() => void) | null = null;

/**
 * Keeps the open account's entry on the phone's list in step with the phone's callsign: whenever it changes (an edit,
 * the account's own callsign arriving, a switch), and once now. Starting again while it runs does nothing more; the
 * returned function stops it. Called once at launch, after the stores have loaded.
 */
export function startCallsignFollowsAccount(): () => void {
  if (stopFollowing) return stopFollowing;
  const follow = writeToOpenEntry;
  const unsubscribe = useProfile.subscribe((state, prev) => {
    if (state.callsign !== prev.callsign) follow(state.callsign);
  });
  follow(useProfile.getState().callsign);
  const stop = () => {
    unsubscribe();
    if (stopFollowing === stop) stopFollowing = null;
  };
  stopFollowing = stop;
  return stop;
}

// Opens run one after the other (a double tap in the picker, the picker during a sign-in), so each compares against
// the file the one before it left open.
let queue: Promise<unknown> = Promise.resolve();

async function openNow(userId: string): Promise<{ switched: boolean }> {
  const phone = usePhoneAccounts.getState();
  const next = phone.accounts.find((a) => a.userId === userId);
  if (!next) throw new Error(`Account ${userId} is not on this phone`);
  if (next.file === getOpenDatabaseFile()) {
    phone.setOpen(userId);
    // The phone's callsign stays; the entry takes it, so a callsign the account never received (offline, refused)
    // isn't lost when the phone switches away and back.
    writeToOpenEntry(useProfile.getState().callsign);
    return { switched: false };
  }
  try {
    await switchAppDatabase(next.file);
  } catch (error) {
    throw new AccountFileError(error);
  }
  clearMissionState();
  const previous = openAccount(usePhoneAccounts.getState());
  // Open first, then the callsign: the open entry follows the phone's, so it is the incoming one that takes it.
  phone.setOpen(userId);
  if (previous && previous.userId !== userId) {
    showCallsignOf(next);
    phone.setSwitchNote({ shown: accountName(next), kept: accountName(previous) });
  }
  return { switched: true };
}

/** Runs a job after every one queued before it (whether that one succeeded or not). */
function enqueue<T>(job: () => Promise<T>): Promise<T> {
  const run = queue.then(job);
  queue = run.catch(() => {});
  return run;
}

/**
 * Opens the missions file of an account on the phone's list. Already open: just marks it the open account. Otherwise
 * switches to its file, clears the map's in-memory state, shows its callsign and leaves a note naming both accounts.
 * A file that won't open throws `AccountFileError` and changes nothing. An open that waited behind a sign-in as another
 * account (a picker tap made while signed out) does nothing: the signed-in account's missions stay open.
 */
export function openAccountOnPhone(userId: string): Promise<{ switched: boolean }> {
  return enqueue(async () => {
    const user = useAccount.getState().user;
    if (user && user.id !== userId) return { switched: false };
    return openNow(userId);
  });
}

/**
 * Keeps a sign-in (sign in, register, restore, reset, confirm): remembers the account, opens its missions, and only
 * then keeps the session, so the phone is never signed in as one account with another's missions open. The open and
 * the sign-in are one step in the queue: no other open runs between them. If its file won't open, the server is told
 * to end the new session and the error is rethrown, still signed out.
 */
export function keepSignIn(res: AuthResponse): Promise<{ switched: boolean }> {
  // An unsent edit made on this account (signed out) is its latest callsign, newer than the server's. An account the
  // server has no callsign for keeps the one its entry holds: the phone's fills it, and it may never have arrived.
  const phone = usePhoneAccounts.getState();
  const held = phone.accounts.find((a) => a.userId === res.user.id)?.callsign;
  const serverHasNone = (res.user.preferred_callsign ?? '').trim() === '';
  phone.remember(res.user, { callsign: useAccount.getState().pendingCallsigns[res.user.id] ?? (serverHasNone ? held : undefined) });
  return enqueue(async () => {
    let result: { switched: boolean };
    try {
      result = await openNow(res.user.id);
    } catch (error) {
      // Best effort and not waited for: if the server never hears, the session ends when its refresh token expires.
      logout(res.tokens.access);
      throw error;
    }
    await useAccount.getState().signedIn(res);
    return result;
  });
}
