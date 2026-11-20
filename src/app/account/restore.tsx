import { useLocalSearchParams } from 'expo-router';

import { signInFrom } from '@/features/account/after-sign-in';
import { RestoreScreen } from '@/features/account/RestoreScreen';

/**
 * `/account/restore?email=…&from=…&due=…&password=1`. `password=1` says Sign in handed the password over in memory
 * (`restore-handoff`); the password itself is never a param. `screens` is how many account screens are open (3 from
 * Create account), default 2 (from Sign in).
 */
export default function RestoreRoute() {
  const { email, from, due, password, screens } = useLocalSearchParams<{ email?: string; from?: string; due?: string; password?: string; screens?: string }>();
  return <RestoreScreen email={email ?? ''} from={signInFrom(from)} due={due || undefined} withPassword={password === '1'} screens={Number(screens) >= 2 ? Number(screens) : undefined} />;
}
