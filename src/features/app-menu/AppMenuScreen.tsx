import Constants from 'expo-constants';
import { useNavigation, useRouter, type Href } from 'expo-router';
import { useRef } from 'react';

import { LinkGroup, type Link } from '@/components/menu/LinkGroup';
import { FormSheet } from '@/components/ui/FormSheet';
import { getApiUrl } from '@/lib/api/config';
import { useAccount } from '@/stores/account';

// Opened from here, the account screens close back to the missions when done.
const SIGN_IN = { pathname: '/account/sign-in', params: { from: 'menu' } } as const;

/**
 * The app menu, a form sheet over the missions (like New mission): Account (or Sign in while signed out), How RTAP works
 * (Help) and About. A
 * row swaps the sheet for its screen, which slides in at once; back returns to the missions. Account isn't there in a build with no
 * account server.
 */
export function AppMenuScreen() {
  const router = useRouter();
  const email = useAccount((s) => s.user?.email ?? null);
  const available = getApiUrl() !== null;
  const version = Constants.expoConfig?.version;
  const navigation = useNavigation();
  // A row's screen slides in the moment it's tapped. Anything pushed while the sheet is up slides in behind it, so the
  // sheet goes at once, without its slide down: its animation is turned off first (a frame, so the native sheet has it
  // before it is removed), then it closes and the screen is pushed together. Waiting for the slide down felt slow.
  const leaving = useRef(false);
  const open = (to: Href) => {
    if (leaving.current) return;
    leaving.current = true;
    navigation.setOptions({ animation: 'none' });
    requestAnimationFrame(() => {
      router.back();
      router.push(to);
    });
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
    { icon: 'help-circle-outline', title: 'How RTAP works', subtitle: 'Host a mission, or join one', onPress: () => open('/help') },
    { icon: 'information-outline', title: 'About', subtitle: version ? `Toolbar guide · version ${version}` : 'Toolbar guide', onPress: () => open('/about') },
  ];
  return (
    // ✕ as well as the swipe: iPhone landscape shows the sheet full screen.
    <FormSheet testID="app-menu" title="Menu" onClose={() => router.back()} closeButton scroll>
      <LinkGroup links={links} />
    </FormSheet>
  );
}
