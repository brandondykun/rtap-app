import type { components } from '@/lib/api/schema';
import { useProfile } from '@/stores/profile';

type User = components['schemas']['User'];

/**
 * Brings the phone's callsign and the account's into step after a sign-in, restore, reset or confirm. Not yet: it does
 * nothing until the callsign rule lands (the account's wins; the phone's fills an empty account).
 */
export async function reconcileCallsign(_user: User): Promise<void> {}

/**
 * Saves a callsign the person typed. For now exactly the profile's own save: normalized, empty clears it, false (and
 * nothing changed) when invalid. Signed in, it will also go to the account.
 */
export function saveCallsign(raw: string): boolean {
  return useProfile.getState().setCallsign(raw);
}
