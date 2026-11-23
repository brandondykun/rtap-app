import { useLocalSearchParams } from 'expo-router';

import { signInFrom } from '@/features/account/after-sign-in';
import { ConfirmEmailScreen } from '@/features/account/ConfirmEmailScreen';

/**
 * `/account/confirm?from=welcome|menu&screens=n&switched=1`. `screens` is how many account screens are open, this one
 * included: 2 after Create account (Sign in under it), 1 when Account opened it. `switched` is set when Create account
 * opened the new account's own missions file.
 */
export default function ConfirmRoute() {
  const { from, screens, switched } = useLocalSearchParams<{ from?: string; screens?: string; switched?: string }>();
  return <ConfirmEmailScreen from={signInFrom(from)} screens={Number(screens) >= 1 ? Number(screens) : 1} switched={switched === '1'} />;
}
