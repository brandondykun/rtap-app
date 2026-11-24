import Storage from 'expo-sqlite/kv-store';

import { forgetFileSynced, isFileSynced, markFileSynced } from './synced-files';

beforeEach(() => {
  Storage.removeItemSync('synced-files');
});

describe('synced files', () => {
  it('a file never marked does not sync', () => {
    expect(isFileSynced('rtap.db')).toBe(false);
  });

  it('a marked file syncs; others still do not', () => {
    markFileSynced('rtap-bbbb.db');
    markFileSynced('rtap-bbbb.db');
    expect(isFileSynced('rtap-bbbb.db')).toBe(true);
    expect(isFileSynced('rtap.db')).toBe(false);
    markFileSynced('rtap.db');
    expect(isFileSynced('rtap.db')).toBe(true);
    expect(isFileSynced('rtap-bbbb.db')).toBe(true);
  });

  it('survives a reload: the marks live in the store, not in memory', () => {
    markFileSynced('rtap.db');
    const stored = Storage.getItemSync('synced-files');
    expect(stored).not.toBeNull();

    let reloaded!: typeof import('./synced-files');
    jest.isolateModules(() => {
      // A fresh module and a fresh store, holding only what was saved (as after a relaunch).
      // eslint-disable-next-line @typescript-eslint/no-require-imports
      require('expo-sqlite/kv-store').default.setItemSync('synced-files', stored);
      // eslint-disable-next-line @typescript-eslint/no-require-imports
      reloaded = require('./synced-files');
    });
    expect(reloaded.isFileSynced('rtap.db')).toBe(true);
    expect(reloaded.isFileSynced('rtap-bbbb.db')).toBe(false);
  });

  it('forgets one file (Fresh install deleted it), keeping the others', () => {
    markFileSynced('rtap.db');
    markFileSynced('rtap-bbbb.db');
    forgetFileSynced('rtap.db');
    forgetFileSynced('never-marked.db');
    expect(isFileSynced('rtap.db')).toBe(false);
    expect(isFileSynced('rtap-bbbb.db')).toBe(true);
  });

  it('an unreadable value counts as nothing synced', () => {
    Storage.setItemSync('synced-files', 'not json');
    expect(isFileSynced('rtap.db')).toBe(false);
    markFileSynced('rtap.db');
    expect(isFileSynced('rtap.db')).toBe(true);
  });
});
