import { router } from 'expo-router';

import type { components } from '@/lib/api/schema';
import { useAccount } from '@/stores/account';
import { useMenu } from '@/stores/menu';

import { reconcileCallsign } from './callsign-sync';

type AuthResponse = components['schemas']['AuthResponse'];

/** Where Sign in was opened: the first-launch welcome, or the app menu. */
export type SignInFrom = 'welcome' | 'menu';

/** Reads a route's `from` param: anything but `welcome` is the menu, whose screens close with back. */
export const signInFrom = (raw: unknown): SignInFrom => (raw === 'welcome' ? 'welcome' : 'menu');

/**
 * Finishes any sign-in (sign in, restore, register, reset): keeps the session, brings the callsign into step, and
 * leaves the account screens. From the welcome it goes on to the missions with nothing to go back to; from the menu
 * it returns to the map with the menu closed. `screens` is how many account screens are open (Sign in alone is 1,
 * Restore over it 2). Signing in never starts sync.
 */
export async function afterSignIn(res: AuthResponse, from: SignInFrom, screens = 1): Promise<void> {
  await useAccount.getState().signedIn(res);
  // Only the phone side is waited for: sending the callsign to the account goes on in the background.
  await reconcileCallsign(res.user);
  if (from === 'welcome') {
    // Sign in replaced the welcome, so it is the bottom screen: drop the ones over it and put the missions in its place.
    if (screens > 1) router.dismiss(screens - 1);
    router.replace('/');
  } else {
    useMenu.getState().closeMenu();
    router.dismiss(screens);
  }
}
