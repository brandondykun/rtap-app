import { Platform } from 'react-native';

const MAX_LENGTH = 100;

type AndroidConstants = { Brand?: string; Manufacturer?: string; Model?: string; Release?: string };

/**
 * A name for this phone in the account's session list, e.g. "iPhone (iOS 18.2)" or "Pixel 8 (Android 15)". Built from
 * React Native's platform constants (expo-device isn't installed); at most 100 characters, the API's limit.
 */
export function deviceLabel(): string {
  let label: string;
  if (Platform.OS === 'ios') {
    label = `${Platform.isPad ? 'iPad' : 'iPhone'} (iOS ${Platform.Version})`;
  } else if (Platform.OS === 'android') {
    const c = Platform.constants as AndroidConstants;
    const model = c.Model?.trim();
    const release = c.Release ?? String(Platform.Version);
    label = model ? `${model} (Android ${release})` : `Android ${release}`;
  } else {
    label = `${Platform.OS} ${Platform.Version ?? ''}`.trim();
  }
  return label.slice(0, MAX_LENGTH);
}
