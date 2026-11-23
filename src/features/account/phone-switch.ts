import { logout } from '@/lib/api/client';
import type { components } from '@/lib/api/schema';
import { getOpenDatabaseFile, switchAppDatabase } from '@/lib/db/app-database';
import { useAccount } from '@/stores/account';
import { useDraft } from '@/stores/draft';
import { useGpsAverage } from '@/stores/gps-average';
import { useInteraction } from '@/stores/interaction';
import { useManualEntry } from '@/stores/manual-entry';
import { useMeasure } from '@/stores/measure';
import { useMenu } from '@/stores/menu';
import { accountName, openAccount, usePhoneAccounts } from '@/stores/phone-accounts';
import { usePlacing } from '@/stores/placing';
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

// Opens run one after the other (a double tap in the picker, the picker during a sign-in), so each compares against
// the file the one before it left open.
let queue: Promise<unknown> = Promise.resolve();

async function openNow(userId: string): Promise<{ switched: boolean }> {
  const phone = usePhoneAccounts.getState();
  const next = phone.accounts.find((a) => a.userId === userId);
  if (!next) throw new Error(`Account ${userId} is not on this phone`);
  if (next.file === getOpenDatabaseFile()) {
    phone.setOpen(userId);
    return { switched: false };
  }
  try {
    await switchAppDatabase(next.file);
  } catch (error) {
    throw new AccountFileError(error);
  }
  clearMissionState();
  const previous = openAccount(usePhoneAccounts.getState());
  phone.setOpen(userId);
  if (previous && previous.userId !== userId) phone.setSwitchNote({ shown: accountName(next), kept: accountName(previous) });
  return { switched: true };
}

/**
 * Opens the missions file of an account on the phone's list. Already open: just marks it the open account. Otherwise
 * switches to its file, clears the map's in-memory state and leaves a note naming both accounts. A file that won't
 * open throws `AccountFileError` and changes nothing.
 */
export function openAccountOnPhone(userId: string): Promise<{ switched: boolean }> {
  const run = queue.then(() => openNow(userId));
  queue = run.catch(() => {});
  return run;
}

/**
 * Keeps a sign-in (sign in, register, restore, reset, confirm): remembers the account, opens its missions, and only
 * then keeps the session, so the phone is never signed in as one account with another's missions open. If its file
 * won't open, the server is told to end the new session and the error is rethrown, still signed out.
 */
export async function keepSignIn(res: AuthResponse): Promise<{ switched: boolean }> {
  usePhoneAccounts.getState().remember(res.user);
  let result: { switched: boolean };
  try {
    result = await openAccountOnPhone(res.user.id);
  } catch (error) {
    // Best effort and not waited for: if the server never hears, the session ends when its refresh token expires.
    logout(res.tokens.access);
    throw error;
  }
  await useAccount.getState().signedIn(res);
  return result;
}
