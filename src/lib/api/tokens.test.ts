import * as SecureStore from 'expo-secure-store';
import Storage from 'expo-sqlite/kv-store';

import { loadTokens, migrateTokenAccessibility, saveTokens } from './tokens';

const store = (SecureStore as unknown as { __store: Map<string, string> }).__store;
const set = SecureStore.setItemAsync as jest.Mock;
const PAIR = { access: 'a', access_expires_at: '2026-01-01T00:00:00Z', refresh: 'r', refresh_expires_at: '2026-02-01T00:00:00Z' };
const OPTS = { keychainAccessible: 'AFTER_FIRST_UNLOCK' };

beforeEach(async () => {
  store.clear();
  set.mockClear();
  await Storage.removeItem('tokens.afterFirstUnlock');
});

describe('tokens', () => {
  it('saves both entries readable after first unlock', async () => {
    await saveTokens(PAIR);
    expect(set).toHaveBeenCalledTimes(2);
    for (const call of set.mock.calls) expect(call[2]).toEqual(OPTS);
  });

  it('migration re-saves existing tokens once', async () => {
    store.set('auth.access', JSON.stringify({ access: 'a', access_expires_at: PAIR.access_expires_at }));
    store.set('auth.refresh', JSON.stringify({ refresh: 'r', refresh_expires_at: PAIR.refresh_expires_at }));
    await migrateTokenAccessibility();
    expect(set).toHaveBeenCalledTimes(2);
    expect(set.mock.calls[0][2]).toEqual(OPTS);
    expect(await loadTokens()).toEqual(PAIR);
    await migrateTokenAccessibility();
    expect(set).toHaveBeenCalledTimes(2);
  });

  it('marks done when there are no tokens', async () => {
    await migrateTokenAccessibility();
    expect(set).not.toHaveBeenCalled();
    expect(await Storage.getItem('tokens.afterFirstUnlock')).toBe('1');
  });

  it('retries next launch when the re-save fails', async () => {
    store.set('auth.access', JSON.stringify({ access: 'a', access_expires_at: PAIR.access_expires_at }));
    store.set('auth.refresh', JSON.stringify({ refresh: 'r', refresh_expires_at: PAIR.refresh_expires_at }));
    set.mockRejectedValueOnce(new Error('locked'));
    await migrateTokenAccessibility();
    expect(await Storage.getItem('tokens.afterFirstUnlock')).toBeNull();
  });
});
