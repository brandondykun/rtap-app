import { useLocalSearchParams } from 'expo-router';

import { signInFrom } from '@/features/account/after-sign-in';
import { ForgotPasswordScreen } from '@/features/account/ForgotPasswordScreen';

/**
 * `/account/forgot?email=…&from=…&screens=…`: opened from Sign in or Restore, which stay under it. `screens` is how many
 * account screens are open, this one included (default 2: Sign in under it).
 */
export default function ForgotRoute() {
  const { email, from, screens } = useLocalSearchParams<{ email?: string; from?: string; screens?: string }>();
  return <ForgotPasswordScreen email={email ?? ''} from={signInFrom(from)} screens={Number(screens) >= 2 ? Number(screens) : undefined} />;
}
