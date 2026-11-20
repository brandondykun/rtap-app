import { useLocalSearchParams } from 'expo-router';

import { signInFrom } from '@/features/account/after-sign-in';
import { SignInScreen } from '@/features/account/SignInScreen';

/** `/account/sign-in?from=welcome|menu`: from the first-launch welcome, or the app menu (the default). */
export default function SignInRoute() {
  const { from } = useLocalSearchParams<{ from?: string }>();
  return <SignInScreen from={signInFrom(from)} />;
}
