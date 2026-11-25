import Constants from 'expo-constants';
import * as Updates from 'expo-updates';

/**
 * This app's version and the update it runs ("1.2.0+3f2a…", or "+built-in" for the one it shipped with): a change means
 * new code, so a row refused for what may have been a bug is worth trying again.
 */
export function appVersionKey(): string {
  return `${Constants.expoConfig?.version ?? '0'}+${Updates.updateId ?? 'built-in'}`;
}
