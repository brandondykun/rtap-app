import { useLocalSearchParams } from 'expo-router';

import { signInFrom } from '@/features/account/after-sign-in';
import { ConfirmEmailScreen } from '@/features/account/ConfirmEmailScreen';

/**
 * `/account/confirm?from=welcome|menu&screens=n&switched=1`. `screens` is how many account screens are open, this one
 * included: 2 after Create account (Sign in under it), 1 when Account opened it. `switched` is set when Create account
 * opened the new account's own missions file. `wait` is the seconds before Resend when the server named them (a code
 * went out moments before); otherwise the code was just sent and Resend waits 60 s.
 */
export default function ConfirmRoute() {
  const { from, screens, switched, wait } = useLocalSearchParams<{ from?: string; screens?: string; switched?: string; wait?: string }>();
  const seconds = Number(wait);
  return (
    <ConfirmEmailScreen
      from={signInFrom(from)}
      screens={Number(screens) >= 1 ? Number(screens) : 1}
      switched={switched === '1'}
      wait={wait !== undefined && Number.isFinite(seconds) && seconds >= 0 ? seconds : undefined}
    />
  );
}
