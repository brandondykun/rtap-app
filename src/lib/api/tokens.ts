import * as SecureStore from 'expo-secure-store';
import Storage from 'expo-sqlite/kv-store';

import type { components } from './schema';

export type TokenPair = components['schemas']['TokenPair'];

// Two entries, each well under the ~2 KB some iOS releases accept per keychain value.
const ACCESS_KEY = 'auth.access';
const REFRESH_KEY = 'auth.refresh';

// Readable once the device has been unlocked since boot, so background location sharing can refresh the session while
// the screen is locked. Only writes carry it: iOS reads find an entry whatever its accessibility.
const WRITE_OPTIONS: SecureStore.SecureStoreOptions = { keychainAccessible: SecureStore.AFTER_FIRST_UNLOCK };
const MIGRATED_FLAG = 'tokens.afterFirstUnlock';

type AccessEntry = Pick<TokenPair, 'access' | 'access_expires_at'>;
type RefreshEntry = Pick<TokenPair, 'refresh' | 'refresh_expires_at'>;

function parse<K extends string>(raw: string | null, keys: readonly K[]): Record<K, string> | null {
  if (!raw) return null;
  try {
    const value: unknown = JSON.parse(raw);
    if (typeof value !== 'object' || value === null) return null;
    const record = value as Record<string, unknown>;
    return keys.every((k) => typeof record[k] === 'string') ? (record as Record<K, string>) : null;
  } catch {
    return null;
  }
}

function rebuild(rawAccess: string | null, rawRefresh: string | null): TokenPair | null {
  const access = parse(rawAccess, ['access', 'access_expires_at'] as const);
  const refresh = parse(rawRefresh, ['refresh', 'refresh_expires_at'] as const);
  if (!access || !refresh) return null;
  return { access: access.access, access_expires_at: access.access_expires_at, refresh: refresh.refresh, refresh_expires_at: refresh.refresh_expires_at };
}

/** The stored pair, or null when signed out, when either half is missing, or when secure storage can't be read. */
export async function loadTokens(): Promise<TokenPair | null> {
  try {
    const [rawAccess, rawRefresh] = await Promise.all([SecureStore.getItemAsync(ACCESS_KEY), SecureStore.getItemAsync(REFRESH_KEY)]);
    return rebuild(rawAccess, rawRefresh);
  } catch {
    return null;
  }
}

/**
 * Saves a pair. The refresh token goes first: it is the one a rotation can't recover once its grace has passed.
 * Each key is deleted before it is set: on iOS, setting a key that exists only updates its value and keeps its old
 * accessibility, so only a fresh item gets AFTER_FIRST_UNLOCK. A crash between delete and set costs a re-sign-in.
 */
export async function saveTokens(pair: TokenPair): Promise<void> {
  const refresh: RefreshEntry = { refresh: pair.refresh, refresh_expires_at: pair.refresh_expires_at };
  const access: AccessEntry = { access: pair.access, access_expires_at: pair.access_expires_at };
  await SecureStore.deleteItemAsync(REFRESH_KEY);
  await SecureStore.setItemAsync(REFRESH_KEY, JSON.stringify(refresh), WRITE_OPTIONS);
  await SecureStore.deleteItemAsync(ACCESS_KEY);
  await SecureStore.setItemAsync(ACCESS_KEY, JSON.stringify(access), WRITE_OPTIONS);
}

export async function clearTokens(): Promise<void> {
  await Promise.all([SecureStore.deleteItemAsync(ACCESS_KEY), SecureStore.deleteItemAsync(REFRESH_KEY)]);
}

/**
 * Once per install: re-saves tokens written before they were readable while locked. Genuinely no tokens counts as
 * done (new sign-ins already save the new way). A failed read or save leaves it for the next launch. Call it through
 * `migrateTokens` in client.ts, which keeps a refresh from saving a newer pair in the middle of it.
 */
export async function migrateTokenAccessibility(): Promise<void> {
  try {
    if ((await Storage.getItem(MIGRATED_FLAG)) === '1') return;
    const [rawAccess, rawRefresh] = await Promise.all([SecureStore.getItemAsync(ACCESS_KEY), SecureStore.getItemAsync(REFRESH_KEY)]);
    if (rawAccess !== null || rawRefresh !== null) {
      const tokens = rebuild(rawAccess, rawRefresh);
      // Half a pair or unreadable entries are not a session: loadTokens treats them as signed out too.
      if (tokens) await saveTokens(tokens);
    }
    await Storage.setItem(MIGRATED_FLAG, '1');
  } catch {
    // Signed-in state is untouched; the next launch tries again.
  }
}
