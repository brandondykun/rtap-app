import { useLocalSearchParams } from 'expo-router';

import { DeleteAccountScreen } from '@/features/account/DeleteAccountScreen';

/**
 * `/account/delete?screens=n`: opened from Account, which stays under it (deleting closes both), or from the Terms gate
 * with `screens=1` (deleting closes Delete alone, so a map under the gate stays).
 */
export default function DeleteAccountRoute() {
  const { screens } = useLocalSearchParams<{ screens?: string }>();
  return <DeleteAccountScreen screens={Number(screens) >= 1 ? Number(screens) : 2} />;
}
