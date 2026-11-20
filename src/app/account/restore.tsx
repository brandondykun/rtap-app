import { useLocalSearchParams } from 'expo-router';

import { signInFrom } from '@/features/account/after-sign-in';
import { RestoreScreen } from '@/features/account/RestoreScreen';

/**
 * `/account/restore?email=…&from=…&due=…&password=1`. `password=1` says Sign in handed the password over in memory
 * (`restore-handoff`); the password itself is never a param.
 */
export default function RestoreRoute() {
  const { email, from, due, password } = useLocalSearchParams<{ email?: string; from?: string; due?: string; password?: string }>();
  return <RestoreScreen email={email ?? ''} from={signInFrom(from)} due={due || undefined} withPassword={password === '1'} />;
}
