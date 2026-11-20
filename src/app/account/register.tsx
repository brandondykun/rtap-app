import { useLocalSearchParams } from 'expo-router';

import { signInFrom } from '@/features/account/after-sign-in';
import { RegisterScreen } from '@/features/account/RegisterScreen';

/** `/account/register?from=welcome|menu`: opened from Sign in, which stays under it. */
export default function RegisterRoute() {
  const { from } = useLocalSearchParams<{ from?: string }>();
  return <RegisterScreen from={signInFrom(from)} />;
}
