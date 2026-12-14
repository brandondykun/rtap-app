import { useLocalSearchParams } from 'expo-router';

import { CombineSheet } from '@/features/account/CombineSheet';

/** At sign-in: whether this device's missions join the account. */
export default function CombineRoute() {
  const { count, email } = useLocalSearchParams<{ count: string; email: string }>();
  return <CombineSheet count={Number(count)} email={email ?? ''} />;
}
