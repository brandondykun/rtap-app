import { useLocalSearchParams } from 'expo-router';
import * as Updates from 'expo-updates';

import { E2eSignInScreen } from '@/features/dev/E2eSignInScreen';
import { getApiUrl } from '@/lib/api/config';

/**
 * Maestro's sign-in link, `<scheme>://e2e-sign-in?refresh=…` (test runs only; see `@/features/dev/e2e-sign-in`). Does
 * nothing on the production channel or against the production API.
 */
export default function E2eSignInRoute() {
  const { refresh } = useLocalSearchParams<{ refresh?: string | string[] }>();
  return <E2eSignInScreen refresh={refresh} channel={Updates.channel ?? null} apiUrl={getApiUrl()} />;
}
