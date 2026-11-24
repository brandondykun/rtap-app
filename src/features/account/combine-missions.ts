import type { AppDb } from '@/lib/db/app-db';
import { takesPhoneMissions, usePhoneAccounts } from '@/stores/phone-accounts';

export const COMBINE_TITLE = "Add this device's missions to your account?";
export const COMBINE_CONFIRM = 'Add and sign in';

/**
 * How many missions on the phone would join this account if it signed in now: those in the open file when the account
 * would take it over (the first account on the phone), otherwise 0.
 */
export async function missionsJoiningAccount(db: AppDb, userId: string): Promise<number> {
  if (!takesPhoneMissions(usePhoneAccounts.getState(), userId)) return 0;
  const row = await db.getOptional<{ n: number }>('SELECT count(*) AS n FROM missions');
  return row?.n ?? 0;
}

/** What signing in does to the phone's missions, and how to keep them apart instead. */
export function combineMessage(count: number, email: string): string {
  const what = count === 1 ? '1 mission. Signing in adds it' : `${count} missions. Signing in adds them`;
  return (
    `This device has ${what} to ${email}. If the account has synced missions from another device, the two lists will combine.\n\n` +
    'To keep them separate, cancel and create a new account instead.'
  );
}
