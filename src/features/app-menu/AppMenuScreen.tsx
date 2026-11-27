import Constants from 'expo-constants';
import { useRouter, type Href } from 'expo-router';
import { useRef } from 'react';

import { LinkGroup, type Link } from '@/components/menu/LinkGroup';
import { FormSheet } from '@/components/ui/FormSheet';
import { getApiUrl } from '@/lib/api/config';
import { useAccount } from '@/stores/account';

// Opened from here, the account screens close back to the missions when done.
const SIGN_IN = { pathname: '/account/sign-in', params: { from: 'menu' } } as const;
/**
 * The row's screen is pushed a moment after the sheet starts closing. Pushed in the same update as the close, the native
 * stack slides it in behind the sheet and it just appears; a moment later it is its own push, and iOS holds it until the
 * sheet is away. Waiting out the whole close (0.3 s) felt slow.
 */
export const SHEET_CLOSE_MS = 100;

/**
 * The app menu, a form sheet over the missions (like New mission): Account (or Sign in while signed out) and About. A
 * row closes the sheet, then slides its screen in, so back returns to the missions. Account isn't there in a build with no
 * account server.
 */
export function AppMenuScreen() {
  const router = useRouter();
  const email = useAccount((s) => s.user?.email ?? null);
  const available = getApiUrl() !== null;
  const version = Constants.expoConfig?.version;
  // One row only: the sheet is still showing (closing) while the screen waits to be pushed.
  const leaving = useRef(false);
  const open = (to: Href) => {
    if (leaving.current) return;
    leaving.current = true;
    router.back();
    setTimeout(() => router.push(to), SHEET_CLOSE_MS);
  };
  const links: Link[] = [
    ...(available
      ? [
          {
            icon: 'account-circle-outline',
            title: 'Account',
            subtitle: email ?? 'Sign in or create an account',
            onPress: () => {
              useAccount.getState().answerAccountsNote();
              open(email === null ? SIGN_IN : '/account');
            },
          } as const,
        ]
      : []),
    { icon: 'information-outline', title: 'About', subtitle: version ? `Toolbar guide · version ${version}` : 'Toolbar guide', onPress: () => open('/about') },
  ];
  return (
    // ✕ as well as the swipe: iPhone landscape shows the sheet full screen.
    <FormSheet testID="app-menu" title="Menu" onClose={() => router.back()} closeButton>
      <LinkGroup links={links} />
    </FormSheet>
  );
}
