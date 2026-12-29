import { useLocalSearchParams } from 'expo-router';
import * as Updates from 'expo-updates';
import { DevSettings } from 'react-native';

import { E2eResetScreen } from '@/features/dev/E2eResetScreen';
import { getApiUrl } from '@/lib/api/config';

/** A release build restarts through expo-updates (on the update it runs); a development build reloads its bundle. */
const reload = async () => {
  if (__DEV__) DevSettings.reload();
  else await Updates.reloadAsync();
};

/**
 * Maestro's reset link, `<scheme>://e2e-reset` (`?ready=1&callsign=…`: past the first run too) (test runs only; see `@/features/dev/E2eResetScreen`): the app as if
 * just installed, then restarted. Does nothing on the production channel or against the production API.
 */
export default function E2eResetRoute() {
  const { ready, callsign } = useLocalSearchParams<{ ready?: string | string[]; callsign?: string | string[] }>();
  return <E2eResetScreen ready={ready} callsign={callsign} channel={Updates.channel ?? null} apiUrl={getApiUrl()} reload={reload} />;
}
