import * as SecureStore from 'expo-secure-store';
import Storage from 'expo-sqlite/kv-store';

import { loadTokens, migrateTokenAccessibility, saveTokens } from './tokens';

const mock = SecureStore as unknown as { __store: Map<string, string>; __accessible: Map<string, string> };
const set = SecureStore.setItemAsync as jest.Mock;
const get = SecureStore.getItemAsync as jest.Mock;
const PAIR = { access: 'a', access_expires_at: '2026-01-01T00:00:00Z', refresh: 'r', refresh_expires_at: '2026-02-01T00:00:00Z' };
const OPTS = { keychainAccessible: 'AFTER_FIRST_UNLOCK' };
const FLAG = 'tokens.afterFirstUnlock';

/** Tokens as an older build saved them: no options, so WHEN_UNLOCKED. */
async function seedOld() {
  await SecureStore.setItemAsync('auth.access', JSON.stringify({ access: 'a', access_expires_at: PAIR.access_expires_at }));
  await SecureStore.setItemAsync('auth.refresh', JSON.stringify({ refresh: 'r', refresh_expires_at: PAIR.refresh_expires_at }));
  set.mockClear();
}

beforeEach(async () => {
  mock.__store.clear();
  mock.__accessible.clear();
  set.mockClear();
  await Storage.removeItem(FLAG);
});

describe('tokens', () => {
  it('saves both entries readable after first unlock', async () => {
    await saveTokens(PAIR);
    expect(set).toHaveBeenCalledTimes(2);
    for (const call of set.mock.calls) expect(call[2]).toEqual(OPTS);
  });

  it('a refresh over old tokens makes them readable after first unlock', async () => {
    await seedOld();
    await saveTokens(PAIR);
    expect(mock.__accessible.get('auth.refresh')).toBe('AFTER_FIRST_UNLOCK');
    expect(mock.__accessible.get('auth.access')).toBe('AFTER_FIRST_UNLOCK');
  });

  it('migration moves old tokens to after first unlock, once', async () => {
    await seedOld();
    expect(mock.__accessible.get('auth.refresh')).toBe('WHEN_UNLOCKED');
    await migrateTokenAccessibility();
    expect(mock.__accessible.get('auth.refresh')).toBe('AFTER_FIRST_UNLOCK');
    expect(mock.__accessible.get('auth.access')).toBe('AFTER_FIRST_UNLOCK');
    expect(await loadTokens()).toEqual(PAIR);
    set.mockClear();
    await migrateTokenAccessibility();
    expect(set).not.toHaveBeenCalled();
  });

  it('marks done when there are genuinely no tokens', async () => {
    await migrateTokenAccessibility();
    expect(set).not.toHaveBeenCalled();
    expect(await Storage.getItem(FLAG)).toBe('1');
  });

  it('does not mark done when the read fails', async () => {
    await seedOld();
    get.mockRejectedValueOnce(new Error('locked'));
    await migrateTokenAccessibility();
    expect(await Storage.getItem(FLAG)).toBeNull();
    await migrateTokenAccessibility();
    expect(mock.__accessible.get('auth.refresh')).toBe('AFTER_FIRST_UNLOCK');
  });

  it('retries next launch when the re-save fails', async () => {
    await seedOld();
    set.mockRejectedValueOnce(new Error('locked'));
    await migrateTokenAccessibility();
    expect(await Storage.getItem(FLAG)).toBeNull();
  });
});
