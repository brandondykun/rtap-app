import { router } from 'expo-router';

import { logout } from '@/lib/api/client';
import type { components } from '@/lib/api/schema';
import { useMenu } from '@/stores/menu';

import { reconcileCallsign } from './callsign-sync';
import { keepSignIn } from './phone-switch';

type AuthResponse = components['schemas']['AuthResponse'];

/** Where Sign in was opened: the first-launch welcome, or the app menu. */
export type SignInFrom = 'welcome' | 'menu';

/** Reads a route's `from` param: anything but `welcome` is the menu, whose screens close with back. */
export const signInFrom = (raw: unknown): SignInFrom => (raw === 'welcome' ? 'welcome' : 'menu');

/**
 * Finishes any sign-in (sign in, restore, register, reset): opens the account's missions and keeps the session,
 * brings the callsign into step, and leaves the account screens. From the welcome it goes on to the missions with
 * nothing to go back to; from the menu it returns to where it was with the menu closed, or to the missions list when
 * another account's missions were open (the mission under the account screens isn't in this account's file).
 * `screens` is how many account screens are open (Sign in alone is 1, Restore over it 2). Signing in never starts sync.
 * `confirm`, when given, is asked first (whether the phone's missions may join the account): declined, or failing, the
 * new session is ended on the server and the phone stays signed out on the same screen.
 */
export async function afterSignIn(
  res: AuthResponse,
  from: SignInFrom,
  screens = 1,
  confirm?: (res: AuthResponse) => Promise<boolean>,
): Promise<void> {
  if (confirm) {
    let yes = false;
    try {
      yes = await confirm(res);
    } finally {
      // Best effort and not waited for, as when the account's file won't open.
      if (!yes) logout(res.tokens.access);
    }
    if (!yes) return;
  }
  const { switched } = await keepSignIn(res);
  // Only the phone side is waited for: sending the callsign to the account goes on in the background. After a switch the
  // note already says whose missions and name are showing: no callsign toast as well.
  await reconcileCallsign(res.user, { quiet: switched });
  if (from === 'welcome') {
    // Sign in replaced the welcome, so it is the bottom screen: drop the ones over it and put the missions in its place.
    if (screens > 1) router.dismiss(screens - 1);
    router.replace('/');
  } else {
    useMenu.getState().closeMenu();
    if (switched) router.dismissAll();
    else router.dismiss(screens);
  }
}
