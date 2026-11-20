import { useLocalSearchParams } from 'expo-router';

import { signInFrom } from '@/features/account/after-sign-in';
import { ConfirmEmailScreen } from '@/features/account/ConfirmEmailScreen';

/**
 * `/account/confirm?from=welcome|menu&screens=n`. `screens` is how many account screens are open, this one included:
 * 2 after Create account (Sign in under it), 1 when Account opened it.
 */
export default function ConfirmRoute() {
  const { from, screens } = useLocalSearchParams<{ from?: string; screens?: string }>();
  return <ConfirmEmailScreen from={signInFrom(from)} screens={Number(screens) >= 1 ? Number(screens) : 1} />;
}
