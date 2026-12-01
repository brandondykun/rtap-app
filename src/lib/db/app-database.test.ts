import type { Schema } from '@powersync/common';

import type { AppDb } from './app-db';

// Every event, in order: a file opened, its first query answered or failed, a listener called, a file closed.
const mockLog: string[] = [];
// Files whose first query fails, as a file that can't be opened would.
const mockBroken = new Set<string>();
const mockOpened: { file: string; synced: boolean; db: AppDb; powerSync: MockPowerSync; close: jest.Mock }[] = [];
// Files marked synced (the kv-store marks, kept here so every freshly loaded module sees them).
const mockSynced = new Set<string>();
// Files still there after a delete.
const mockUndeletable = new Set<string>();

type MockPowerSync = { waitForReady: jest.Mock; updateSchema: jest.Mock; execute: jest.Mock };

jest.mock('./synced-files', () => ({
  isFileSynced: (file: string) => mockSynced.has(file),
  markFileSynced: (file: string) => {
    mockLog.push(`mark ${file}`);
    mockSynced.add(file);
  },
  forgetFileSynced: (file: string) => {
    mockLog.push(`unmark ${file}`);
    mockSynced.delete(file);
  },
}));

jest.mock('./powersync-db', () => ({
  createPowerSyncAppDb: (file: string, { synced }: { synced: boolean }) => {
    mockLog.push(`open ${file}${synced ? ' synced' : ''}`);
    const close = jest.fn(async () => {
      mockLog.push(`close ${file}`);
    });
    const getOptional = jest.fn(async () => {
      // A tick later, as a real database's setup would.
      await Promise.resolve();
      if (mockBroken.has(file)) {
        mockLog.push(`failed ${file}`);
        throw new Error(`can't open ${file}`);
      }
      mockLog.push(`ready ${file}`);
      return null;
    });
    const db = { getOptional } as unknown as AppDb;
    const powerSync: MockPowerSync = {
      waitForReady: jest.fn(async () => {
        mockLog.push(`wait ${file}`);
      }),
      updateSchema: jest.fn(async (schema: Schema) => {
        mockLog.push(`schema ${file} ${schema.tables.find((t) => t.name === 'synced_missions')?.viewName}`);
      }),
      // The shared views, made after the schema changes: logged once per switch.
      execute: jest.fn(async (sql: string) => {
        if (sql === 'DROP VIEW IF EXISTS missions') mockLog.push(`views ${file}`);
      }),
    };
    mockOpened.push({ file, synced, db, powerSync, close });
    // The switch's hold just runs its work: these files have no queries to hold.
    const gate = { hold: (work: () => Promise<unknown>) => work() };
    return { db, powerSync, gate, close };
  },
  deletePowerSyncDbFile: (file: string) => {
    mockLog.push(`delete ${file}`);
    return !mockUndeletable.has(file);
  },
}));

type AppDatabaseModule = typeof import('./app-database');
type CommandContextModule = typeof import('./app-command-context');

/** Fresh module state per test: nothing opened, no initial file set. */
function load(): { appDatabase: AppDatabaseModule; commandContext: CommandContextModule } {
  let modules!: { appDatabase: AppDatabaseModule; commandContext: CommandContextModule };
  jest.isolateModules(() => {
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    modules = { appDatabase: require('./app-database'), commandContext: require('./app-command-context') };
  });
  return modules;
}

/** The log without first queries answered (when they land depends on the test's awaits). */
const withoutReady = (log: string[]) => log.filter((e) => !e.startsWith('ready '));
const opened = (file: string) => mockOpened.filter((o) => o.file === file);
/** Lets a macrotask run: the old file closes in one, after React has had the swap to re-render. */
const nextMacrotask = () => new Promise((resolve) => setTimeout(resolve, 0));

beforeEach(() => {
  mockLog.length = 0;
  mockBroken.clear();
  mockOpened.length = 0;
  mockSynced.clear();
  mockUndeletable.clear();
  jest.spyOn(console, 'error').mockImplementation(() => {});
});

afterEach(() => {
  jest.restoreAllMocks();
});

it('opens the initial file on first use', () => {
  const { appDatabase } = load();
  appDatabase.setInitialDatabaseFile('rtap-u2.db');

  const db = appDatabase.getAppDatabase();

  expect(mockOpened.map((o) => o.file)).toEqual(['rtap-u2.db']);
  expect(db).toBe(mockOpened[0].db);
  expect(appDatabase.getAppDatabase()).toBe(db);
  expect(appDatabase.getOpenDatabaseFile()).toBe('rtap-u2.db');
  // Set too late: the open file stays.
  appDatabase.setInitialDatabaseFile('rtap-u3.db');
  expect(appDatabase.getOpenDatabaseFile()).toBe('rtap-u2.db');
  expect(mockOpened).toHaveLength(1);
});

it('opens the default file when no initial file was set', () => {
  const { appDatabase } = load();
  appDatabase.getAppDatabase();
  expect(appDatabase.getOpenDatabaseFile()).toBe('rtap.db');
});

it('switching opens the new file, swaps, notifies, then closes the old one', async () => {
  const { appDatabase } = load();
  appDatabase.getAppDatabase();
  await Promise.resolve();
  mockLog.length = 0;
  const listener = jest.fn(() => {
    mockLog.push(`listener sees ${appDatabase.getOpenDatabaseFile()}`);
  });
  appDatabase.onAppDatabaseChange(listener);

  await appDatabase.switchAppDatabase('rtap-u2.db');

  // The switch is done once swapped; the old file is still open for cleanups that run as screens re-render.
  expect(mockLog).toEqual(['open rtap-u2.db', 'ready rtap-u2.db', 'listener sees rtap-u2.db']);
  expect(appDatabase.getAppDatabase()).toBe(opened('rtap-u2.db')[0].db);
  expect(listener).toHaveBeenCalledTimes(1);

  await nextMacrotask();
  expect(mockLog).toEqual(['open rtap-u2.db', 'ready rtap-u2.db', 'listener sees rtap-u2.db', 'close rtap.db']);
});

it('a listener that throws is logged: the switch still completes and the old file still closes', async () => {
  const { appDatabase } = load();
  appDatabase.getAppDatabase();
  const after = jest.fn();
  appDatabase.onAppDatabaseChange(() => {
    throw new Error('listener broke');
  });
  appDatabase.onAppDatabaseChange(after);

  await expect(appDatabase.switchAppDatabase('rtap-u2.db')).resolves.toBeUndefined();

  expect(after).toHaveBeenCalledTimes(1);
  expect(appDatabase.getOpenDatabaseFile()).toBe('rtap-u2.db');
  expect(console.error).toHaveBeenCalledWith('[db] change listener failed', expect.any(Error));
  await nextMacrotask();
  expect(opened('rtap.db')[0].close).toHaveBeenCalledTimes(1);
});

it('a file that will not open leaves the old one open and rejects', async () => {
  const { appDatabase } = load();
  const old = appDatabase.getAppDatabase();
  const listener = jest.fn();
  appDatabase.onAppDatabaseChange(listener);
  mockBroken.add('rtap-u2.db');

  await expect(appDatabase.switchAppDatabase('rtap-u2.db')).rejects.toThrow("can't open rtap-u2.db");

  expect(listener).not.toHaveBeenCalled();
  expect(appDatabase.getOpenDatabaseFile()).toBe('rtap.db');
  expect(appDatabase.getAppDatabase()).toBe(old);
  expect(opened('rtap-u2.db')[0].close).toHaveBeenCalledTimes(1);
  expect(opened('rtap.db')[0].close).not.toHaveBeenCalled();
});

it('switching to the open file does nothing', async () => {
  const { appDatabase } = load();
  appDatabase.setInitialDatabaseFile('rtap-u2.db');
  const db = appDatabase.getAppDatabase();
  const listener = jest.fn();
  appDatabase.onAppDatabaseChange(listener);

  await appDatabase.switchAppDatabase('rtap-u2.db');

  expect(mockOpened).toHaveLength(1);
  expect(listener).not.toHaveBeenCalled();
  expect(appDatabase.getAppDatabase()).toBe(db);
});

it('two switches run one after the other', async () => {
  const { appDatabase } = load();
  appDatabase.getAppDatabase();
  await Promise.resolve();
  mockLog.length = 0;
  appDatabase.onAppDatabaseChange(() => {
    mockLog.push(`swap to ${appDatabase.getOpenDatabaseFile()}`);
  });

  const first = appDatabase.switchAppDatabase('rtap-u2.db');
  const second = appDatabase.switchAppDatabase('rtap-u3.db');
  // A double tap: the second waits, then finds its file already open.
  const third = appDatabase.switchAppDatabase('rtap-u3.db');
  await Promise.all([first, second, third]);
  await nextMacrotask();

  // Each swap finishes before the next opens; the old files close once React has had each swap.
  expect(mockLog.filter((e) => !e.startsWith('close'))).toEqual([
    'open rtap-u2.db',
    'ready rtap-u2.db',
    'swap to rtap-u2.db',
    'open rtap-u3.db',
    'ready rtap-u3.db',
    'swap to rtap-u3.db',
  ]);
  expect(mockLog.filter((e) => e.startsWith('close'))).toEqual(['close rtap.db', 'close rtap-u2.db']);
  expect(appDatabase.getOpenDatabaseFile()).toBe('rtap-u3.db');
});

it('a failed switch does not stop the next one', async () => {
  const { appDatabase } = load();
  appDatabase.getAppDatabase();
  mockBroken.add('rtap-u2.db');

  const failed = appDatabase.switchAppDatabase('rtap-u2.db');
  const next = appDatabase.switchAppDatabase('rtap-u3.db');

  await expect(failed).rejects.toThrow();
  await next;
  expect(appDatabase.getOpenDatabaseFile()).toBe('rtap-u3.db');
});

it('an error closing the old file is logged, not thrown', async () => {
  const { appDatabase } = load();
  appDatabase.getAppDatabase();
  opened('rtap.db')[0].close.mockRejectedValueOnce(new Error('busy'));

  await appDatabase.switchAppDatabase('rtap-u2.db');
  await nextMacrotask();

  expect(appDatabase.getOpenDatabaseFile()).toBe('rtap-u2.db');
  expect(console.error).toHaveBeenCalledWith('[db] close failed', expect.any(Error));
});

it('a listener can unsubscribe', async () => {
  const { appDatabase } = load();
  appDatabase.getAppDatabase();
  const listener = jest.fn();
  const unsubscribe = appDatabase.onAppDatabaseChange(listener);
  unsubscribe();

  await appDatabase.switchAppDatabase('rtap-u2.db');

  expect(listener).not.toHaveBeenCalled();
});

it('the command context changes after a switch', async () => {
  const { appDatabase, commandContext } = load();
  const before = commandContext.getAppCommandContext();
  expect(commandContext.getAppCommandContext()).toBe(before);
  expect(before.db).toBe(opened('rtap.db')[0].db);

  await appDatabase.switchAppDatabase('rtap-u2.db');

  const after = commandContext.getAppCommandContext();
  expect(after).not.toBe(before);
  expect(after.db).toBe(opened('rtap-u2.db')[0].db);
  expect(commandContext.getAppCommandContext()).toBe(after);
});

it('opens a file marked synced with the synced schema, others with the local one', async () => {
  mockSynced.add('rtap-u2.db');
  const { appDatabase } = load();
  appDatabase.getAppDatabase();
  await appDatabase.switchAppDatabase('rtap-u2.db');
  expect(mockOpened.map((o) => [o.file, o.synced])).toEqual([
    ['rtap.db', false],
    ['rtap-u2.db', true],
  ]);
  expect(appDatabase.getOpenPowerSync()).toBe(opened('rtap-u2.db')[0].powerSync);
});

it('switching the open file to synced changes its schema once it is ready, then marks it', async () => {
  const { appDatabase } = load();
  appDatabase.getAppDatabase();
  await Promise.resolve();
  mockLog.length = 0;

  await appDatabase.switchOpenFileToSynced('rtap.db');

  expect(mockLog).toEqual(['wait rtap.db', 'schema rtap.db synced_missions', 'views rtap.db', 'mark rtap.db']);
  // Already synced: nothing to do.
  await appDatabase.switchOpenFileToSynced('rtap.db');
  expect(opened('rtap.db')[0].powerSync.updateSchema).toHaveBeenCalledTimes(1);
  // The same file, opened again, opens synced.
  await appDatabase.switchAppDatabase('rtap-u2.db');
  await appDatabase.switchAppDatabase('rtap.db');
  expect(opened('rtap.db').map((o) => o.synced)).toEqual([false, true]);
});

it('a schema change that fails leaves the file unmarked and rejects', async () => {
  const { appDatabase } = load();
  appDatabase.getAppDatabase();
  opened('rtap.db')[0].powerSync.updateSchema.mockRejectedValueOnce(new Error('locked'));

  await expect(appDatabase.switchOpenFileToSynced('rtap.db')).rejects.toThrow('locked');

  expect(mockSynced.has('rtap.db')).toBe(false);
  // The queue goes on.
  await appDatabase.switchAppDatabase('rtap-u2.db');
  expect(appDatabase.getOpenDatabaseFile()).toBe('rtap-u2.db');
});

it('switching to synced does nothing and rejects when another file is open by its turn', async () => {
  const { appDatabase } = load();
  appDatabase.getAppDatabase();

  // Subscribed on rtap.db, then switched to another account before the queued switch ran.
  const fileSwitch = appDatabase.switchAppDatabase('rtap-u2.db');
  const toSynced = appDatabase.switchOpenFileToSynced('rtap.db');
  await fileSwitch;
  await expect(toSynced).rejects.toThrow("Can't switch rtap.db to synced: rtap-u2.db is open");

  expect(opened('rtap-u2.db')[0].powerSync.waitForReady).not.toHaveBeenCalled();
  expect(opened('rtap-u2.db')[0].powerSync.updateSchema).not.toHaveBeenCalled();
  expect(opened('rtap.db')[0].powerSync.updateSchema).not.toHaveBeenCalled();
  expect([...mockSynced]).toEqual([]);
  // The queue goes on.
  await appDatabase.switchOpenFileToSynced('rtap-u2.db');
  expect([...mockSynced]).toEqual(['rtap-u2.db']);
});

it('lib and the device accounts store agree on the first file', () => {
  const { appDatabase } = load();
  // The store's FIRST_FILE (src/stores/phone-accounts.ts) is the same literal; lib can't import the store.
  expect(appDatabase.DEFAULT_DB_FILE).toBe('rtap.db');
});

it('a switch waits for the before-switch hook (sync disconnecting) before it opens the new file', async () => {
  const { appDatabase } = load();
  appDatabase.getAppDatabase();
  await Promise.resolve();
  mockLog.length = 0;
  let finish!: () => void;
  appDatabase.onBeforeFileSwitch(() => {
    mockLog.push(`disconnect ${appDatabase.getOpenDatabaseFile()}`);
    return new Promise<void>((resolve) => {
      finish = () => {
        mockLog.push('disconnected');
        resolve();
      };
    });
  });

  const switching = appDatabase.switchAppDatabase('rtap-u2.db');
  await nextMacrotask();
  // Earlier tests' old files close in macrotasks too.
  const events = () => mockLog.filter((e) => !e.startsWith('close'));
  expect(events()).toEqual(['disconnect rtap.db']);
  finish();
  await switching;

  expect(events()).toEqual(['disconnect rtap.db', 'disconnected', 'open rtap-u2.db', 'ready rtap-u2.db']);
  // Not for the file that is already open.
  await appDatabase.switchAppDatabase('rtap-u2.db');
  expect(mockLog.filter((e) => e.startsWith('disconnect '))).toHaveLength(1);
});

it('a before-switch hook that fails keeps the old file open and rejects', async () => {
  const { appDatabase } = load();
  appDatabase.getAppDatabase();
  appDatabase.onBeforeFileSwitch(async () => {
    throw new Error('still connected');
  });

  await expect(appDatabase.switchAppDatabase('rtap-u2.db')).rejects.toThrow('still connected');

  expect(appDatabase.getOpenDatabaseFile()).toBe('rtap.db');
  expect(opened('rtap-u2.db')).toHaveLength(0);
  appDatabase.onBeforeFileSwitch(null);
  await appDatabase.switchAppDatabase('rtap-u2.db');
  expect(appDatabase.getOpenDatabaseFile()).toBe('rtap-u2.db');
});

it('switching the open file to synced tells the listeners, so open screens read the synced tables', async () => {
  const { appDatabase } = load();
  appDatabase.getAppDatabase();
  const listener = jest.fn();
  appDatabase.onAppDatabaseChange(listener);

  expect(appDatabase.isOpenFileSynced()).toBe(false);
  await appDatabase.switchOpenFileToSynced('rtap.db');

  expect(listener).toHaveBeenCalledTimes(1);
  expect(appDatabase.isOpenFileSynced()).toBe(true);
  // Already synced: nothing changes, nobody is told.
  await appDatabase.switchOpenFileToSynced('rtap.db');
  expect(listener).toHaveBeenCalledTimes(1);
});

it('switching to synced runs the copy before the listeners hear of it, so screens re-read only once it is done', async () => {
  const { appDatabase } = load();
  const db = appDatabase.getAppDatabase();
  appDatabase.onAppDatabaseChange(() => mockLog.push('notify'));
  mockLog.length = 0;
  const copy = jest.fn(async (copied: AppDb) => {
    expect(copied).toBe(db);
    expect(appDatabase.isOpenFileSynced()).toBe(true);
    mockLog.push('copy');
  });

  await appDatabase.switchOpenFileToSynced('rtap.db', copy);

  expect(withoutReady(mockLog)).toEqual(['wait rtap.db', 'schema rtap.db synced_missions', 'views rtap.db', 'mark rtap.db', 'copy', 'notify']);
});

it('a copy that fails after the switch is logged, and the listeners still hear of the switch', async () => {
  const { appDatabase } = load();
  appDatabase.getAppDatabase();
  const listener = jest.fn();
  appDatabase.onAppDatabaseChange(listener);

  await appDatabase.switchOpenFileToSynced('rtap.db', async () => {
    throw new Error('copy failed');
  });

  expect(listener).toHaveBeenCalledTimes(1);
  expect(console.error).toHaveBeenCalledWith('[db] copy after the switch failed', expect.any(Error));
});

describe('deleteDatabaseFile (Fresh install)', () => {
  it('deletes a file that is not open, after it has closed, and forgets that it syncs', async () => {
    const { appDatabase } = load();
    mockSynced.add('rtap-u2.db');
    appDatabase.setInitialDatabaseFile('rtap-u2.db');
    appDatabase.getAppDatabase();
    await appDatabase.switchAppDatabase('rtap.db');
    mockLog.length = 0;

    // Asked before the switched-from file has closed: it waits for that close.
    await appDatabase.deleteDatabaseFile('rtap-u2.db');

    expect(mockLog.filter((e) => e.endsWith('rtap-u2.db'))).toEqual(['close rtap-u2.db', 'delete rtap-u2.db', 'unmark rtap-u2.db']);
    expect(appDatabase.getOpenDatabaseFile()).toBe('rtap.db');
  });

  it('deleting the open file closes it, deletes it, then opens rtap.db in its place and tells the listeners', async () => {
    const { appDatabase } = load();
    mockSynced.add('rtap-u2.db');
    appDatabase.setInitialDatabaseFile('rtap-u2.db');
    appDatabase.getAppDatabase();
    const listener = jest.fn(() => mockLog.push('notify'));
    appDatabase.onAppDatabaseChange(listener);
    mockLog.length = 0;

    await appDatabase.deleteDatabaseFile('rtap-u2.db');

    expect(withoutReady(mockLog)).toEqual(['close rtap-u2.db', 'delete rtap-u2.db', 'unmark rtap-u2.db', 'open rtap.db', 'notify']);
    expect(appDatabase.getOpenDatabaseFile()).toBe('rtap.db');
    expect(appDatabase.isOpenFileSynced()).toBe(false);
  });

  it('a file still there after the delete keeps its mark and rejects; an open one is replaced by rtap.db all the same', async () => {
    const { appDatabase } = load();
    mockSynced.add('rtap-u2.db');
    mockUndeletable.add('rtap-u2.db');
    appDatabase.setInitialDatabaseFile('rtap-u2.db');
    appDatabase.getAppDatabase();

    await expect(appDatabase.deleteDatabaseFile('rtap-u2.db')).rejects.toThrow('still there');

    expect(mockSynced.has('rtap-u2.db')).toBe(true);
    expect(appDatabase.getOpenDatabaseFile()).toBe('rtap.db');
  });

  it('deleting rtap.db while it is open opens a new, empty rtap.db that does not sync', async () => {
    const { appDatabase } = load();
    mockSynced.add('rtap.db');
    appDatabase.getAppDatabase();
    mockLog.length = 0;

    await appDatabase.deleteDatabaseFile('rtap.db');

    expect(withoutReady(mockLog)).toEqual(['close rtap.db', 'delete rtap.db', 'unmark rtap.db', 'open rtap.db']);
    expect(opened('rtap.db').map((o) => o.synced)).toEqual([true, false]);
  });
});

it('the actor is the device until the file syncs, then the account that owns the file', async () => {
  const { appDatabase, commandContext } = load();
  const deviceId = commandContext.getAppCommandContext().actorId();
  commandContext.onSyncedFileActor((file) => (file === 'rtap.db' ? 'PUB-1' : null));
  const local = commandContext.getAppCommandContext();
  expect(local.actorId()).toBe(deviceId);

  await appDatabase.switchOpenFileToSynced('rtap.db');

  // A new context: screens holding the old one re-subscribe.
  const synced = commandContext.getAppCommandContext();
  expect(synced).not.toBe(local);
  expect(synced.db).toBe(local.db);
  expect(synced.actorId()).toBe('PUB-1');
  expect(commandContext.getAppCommandContext()).toBe(synced);

  // A synced file with no account known for it falls back to the device.
  mockSynced.add('rtap-u2.db');
  await appDatabase.switchAppDatabase('rtap-u2.db');
  expect(commandContext.getAppCommandContext().actorId()).toBe(deviceId);
});
