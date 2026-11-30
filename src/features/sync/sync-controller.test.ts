/**
 * @jest-environment node
 */
import { copyId, lapseGeneration } from '@/features/sharing/copy-mission';
import type { components } from '@/lib/api/schema';
import type { AppDb } from '@/lib/db/app-db';
import { insertRows } from '@/lib/db/insert-rows';
import * as mockSql from '@/lib/db/sql-test-db';
import { emptyUploadQueue, seedFixtures } from '@/lib/sync/test-fixtures';
import type { PhoneAccount } from '@/stores/phone-accounts';

type User = components['schemas']['User'];
type SyncToken = components['schemas']['SyncToken'];
type Connector = { fetchCredentials(): Promise<unknown>; uploadData(db: unknown): Promise<void> };

// Every event in order: files opened, passes asked for, connects and disconnects.
const mockLog: string[] = [];
// One test database per file name, kept across switches (opened again with the schema the file has now).
const mockFiles = new Map<string, AppDb>();

jest.mock('@/lib/db/powersync-db', () => ({
  createPowerSyncAppDb: (file: string, { synced }: { synced: boolean }) => {
    mockLog.push(`open ${file}`);
    let db = mockFiles.get(file);
    const reopen = db ? mockSql.reopenSqlTestDb(db, { synced }) : Promise.resolve();
    if (!db) {
      db = mockSql.createSqlTestDb({ synced });
      mockFiles.set(file, db);
    }
    const ready = db;
    // Queries wait for the reopen, as PowerSync's wait for its setup.
    const wrapped: AppDb = {
      getAll: async (sql, params) => (await reopen, ready.getAll(sql, params)),
      getOptional: async (sql, params) => (await reopen, ready.getOptional(sql, params)),
      execute: async (sql, params) => (await reopen, ready.execute(sql, params)),
      writeTransaction: async (fn) => (await reopen, ready.writeTransaction(fn)),
      watch: (sql, params, tables) => ready.watch(sql, params, tables),
    };
    const powerSync = {
      waitForReady: async () => {
        await reopen;
        await mockSql.sqlTestPowerSync(ready).waitForReady();
      },
      updateSchema: (schema: unknown) => mockSql.sqlTestPowerSync(ready).updateSchema(schema as never),
    };
    // Closing is left to the test cleanup: the file is opened again later.
    return { db: wrapped, powerSync, close: async () => {} };
  },
}));

const NOW = Date.now();
const LIMITS: SyncToken['limits'] = { max_upload_bytes: 1_000_000, max_upload_operations: 1000, fields: { missions: { name: 256 }, map_items: { name: 256 } } };
const pass = (): SyncToken => ({ token: 'pass', expires_at: new Date(NOW + 300_000).toISOString(), endpoint: 'https://sync.test', limits: LIMITS });

const json = (status: number, body: unknown) => new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });
const refusal = (status: number, code: string) => json(status, { code, detail: 'No.' });

/** How the server answers each path; a pass by default. */
let answers: Record<string, () => Response | Promise<Response>>;
const fetchMock = jest.fn(async (input: RequestInfo | URL) => {
  const path = new URL((input as Request).url).pathname;
  if (path === '/api/v1/sync/token/') mockLog.push('pass');
  const answer = answers[path];
  if (!answer) throw new Error(`Unexpected request ${path}`);
  return answer();
});

const subscription = (expiresAt: number) => ({ plan: 'battalion', source: 'dev', expires_at: new Date(expiresAt).toISOString(), seats: 300 }) as User['subscription'];
const user = (id: string, sub: User['subscription']): User => ({
  id,
  email: `${id}@test`,
  email_confirmed: true,
  public_id: `PUB-${id}`,
  date_joined: '2026-01-01T00:00:00Z',
  subscription: sub, subscription_ended_at: null, op_passes: [], live_locations: false,
});
const account = (id: string, file: string): PhoneAccount => ({ userId: id, publicId: `PUB-${id}`, callsign: '', email: `${id}@test`, file });

type Modules = {
  controller: typeof import('./sync-controller');
  appDatabase: typeof import('@/lib/db/app-database');
  commandContext: typeof import('@/lib/db/app-command-context');
  syncedFiles: typeof import('@/lib/db/synced-files');
  account: typeof import('@/stores/account');
  phone: typeof import('@/stores/phone-accounts');
  toast: typeof import('@/stores/toast');
};

/** Fresh app state per test: nothing open, nobody signed in, nothing marked synced. */
function load(): Modules {
  let modules!: Modules;
  jest.isolateModules(() => {
    /* eslint-disable @typescript-eslint/no-require-imports */
    modules = {
      controller: require('./sync-controller'),
      appDatabase: require('@/lib/db/app-database'),
      commandContext: require('@/lib/db/app-command-context'),
      syncedFiles: require('@/lib/db/synced-files'),
      account: require('@/stores/account'),
      phone: require('@/stores/phone-accounts'),
      toast: require('@/stores/toast'),
    };
    /* eslint-enable @typescript-eslint/no-require-imports */
  });
  return modules;
}

/**
 * A started controller with fake connections to the sync service, recording each connect's connector. `settle` runs it
 * once more and waits until it is idle.
 */
function start(m: Modules) {
  const connectors: Connector[] = [];
  const uploaded: (() => void)[] = [];
  const deps = {
    state: () => ({
      user: m.account.useAccount.getState().user,
      openAccount: m.phone.openAccount(m.phone.usePhoneAccounts.getState()),
      now: Date.now() + clockAhead,
    }),
    connect: jest.fn(async (file: string, connector: Connector, onUploaded: () => void) => {
      if (m.appDatabase.getOpenDatabaseFile() !== file) return false;
      mockLog.push(`connect ${file}`);
      connectors.push(connector);
      uploaded.push(onUploaded);
      return true;
    }),
    disconnect: jest.fn(async () => {
      mockLog.push('disconnect');
    }),
    refreshMe: jest.fn(async () => {}),
  };
  const stop = m.controller.startSync(deps as never);
  stops.push(stop);
  return { deps, connectors, uploaded, settle: () => m.controller.requestSync() };
}

const stops: (() => void)[] = [];
/** How far the controller's clock runs ahead of the real one. */
let clockAhead = 0;

/** Signs `u` in with `file` open as their own. */
function signIn(m: Modules, u: User, file: string): void {
  m.appDatabase.setInitialDatabaseFile(file);
  m.phone.usePhoneAccounts.setState({ accounts: [account(u.id, file)], openUserId: u.id });
  m.account.useAccount.setState({ user: u });
}

const db = (m: Modules) => m.appDatabase.getAppDatabase();
const count = async (d: AppDb, sql: string) => (await d.getOptional<{ n: number }>(`SELECT COUNT(*) AS n FROM (${sql})`))!.n;
const withoutDisconnects = (log: string[]) => log.filter((e) => e !== 'disconnect');
const toast = (m: Modules) => m.toast.useToast.getState().toast;

const MISSION = '01111111-1111-4111-8111-111111111111';
const ITEM = '11111111-1111-4111-8111-111111111111';

beforeEach(() => {
  mockLog.length = 0;
  mockFiles.clear();
  answers = {
    '/api/v1/sync/token/': () => json(200, pass()),
    '/api/v1/sync/upload/': () => json(200, { set_aside: [] }),
    '/api/v1/departures/': () => json(200, []),
  };
  fetchMock.mockClear();
  globalThis.fetch = fetchMock as unknown as typeof fetch;
  process.env.EXPO_PUBLIC_API_URL = 'http://api.test';
  clockAhead = 0;
});

afterEach(() => {
  stops.splice(0).forEach((stop) => stop());
});

describe('shouldSync', () => {
  const { controller } = load();
  const a = user('a', subscription(NOW + 60_000));
  it.each([
    ['signed out', { user: null, openAccount: account('a', 'a.db') }, false],
    ["another account's file open", { user: a, openAccount: account('b', 'b.db') }, false],
    ['no account open', { user: a, openAccount: null }, false],
    ['no subscription', { user: user('a', null), openAccount: account('a', 'a.db') }, false],
    ['subscription expired', { user: user('a', subscription(NOW - 1)), openAccount: account('a', 'a.db') }, false],
    ['own file, subscription active', { user: a, openAccount: account('a', 'a.db') }, true],
  ])('%s', (_, s, expected) => {
    expect(controller.shouldSync({ ...s, now: NOW })).toBe(expected);
  });
});

it('a subscribed account connects its own file: checked, switched, copied, then connected', async () => {
  const m = load();
  signIn(m, user('a', subscription(NOW + 600_000)), 'a.db');
  const rows = await seedFixtures(db(m));
  const listener = jest.fn();
  m.appDatabase.onAppDatabaseChange(listener);

  const { settle } = start(m);
  await settle();

  expect(mockLog).toEqual(['open a.db', 'pass', 'connect a.db']);
  expect(m.syncedFiles.isFileSynced('a.db')).toBe(true);
  // Open screens were told, so they read the synced tables.
  expect(listener).toHaveBeenCalled();
  expect(await count(db(m), 'SELECT id FROM missions')).toBe(rows.missions.length);
  expect(await count(db(m), 'SELECT id FROM ps_crud')).toBeGreaterThan(0);
  // Records are stamped with the account's public id from now on.
  expect(m.commandContext.getAppCommandContext().actorId()).toBe('PUB-a');
});

describe('back in the foreground', () => {
  /** Connected, with the pass PowerSync fetched (it lasts 5 minutes from NOW). */
  async function connected() {
    const m = load();
    signIn(m, user('a', subscription(NOW + 3_600_000)), 'a.db');
    await m.appDatabase.switchOpenFileToSynced('a.db');
    const started = start(m);
    await started.settle();
    await started.connectors[0].fetchCredentials();
    mockLog.length = 0;
    return { m, ...started };
  }

  it('after the pass expired, reconnects, so PowerSync starts with a new pass instead of the expired one', async () => {
    const { m, deps } = await connected();
    clockAhead = 301_000;
    await m.controller.syncOnForeground();
    expect(withoutDisconnects(mockLog)).toEqual(['connect a.db']);
    expect(mockLog[0]).toBe('disconnect');
    expect(deps.connect).toHaveBeenCalledTimes(2);
  });

  it('with the pass still good, leaves the connection alone', async () => {
    const { m, deps } = await connected();
    clockAhead = 60_000;
    await m.controller.syncOnForeground();
    expect(mockLog).toEqual([]);
    expect(deps.connect).toHaveBeenCalledTimes(1);
  });
});

it('a file switched to synced whose copy was cut short is copied before it connects', async () => {
  const m = load();
  signIn(m, user('a', subscription(NOW + 600_000)), 'a.db');
  const rows = await seedFixtures(db(m));
  // The app died right after the switch.
  await m.appDatabase.switchOpenFileToSynced('a.db');
  expect(await count(db(m), 'SELECT id FROM missions')).toBe(0);

  const { settle } = start(m);
  await settle();

  expect(await count(db(m), 'SELECT id FROM missions')).toBe(rows.missions.length);
  // A synced file needs no pre-check pass: the connect fetches its own.
  expect(mockLog).toEqual(['open a.db', 'connect a.db']);
});

it('switching phone account disconnects before the new file opens, and connects it only with a new pass', async () => {
  const m = load();
  signIn(m, user('a', subscription(NOW + 600_000)), 'a.db');
  const { settle, connectors } = start(m);
  await settle();
  expect(mockLog).toEqual(['open a.db', 'pass', 'connect a.db']);
  mockLog.length = 0;

  // B signs in on this phone (as keepSignIn does: the file first, then the account).
  m.phone.usePhoneAccounts.setState((s) => ({ accounts: [...s.accounts, account('b', 'b.db')] }));
  await m.appDatabase.switchAppDatabase('b.db');
  m.phone.usePhoneAccounts.setState({ openUserId: 'b' });
  m.account.useAccount.setState({ user: user('b', subscription(NOW + 600_000)) });
  await settle();

  expect(mockLog.indexOf('disconnect')).toBeLessThan(mockLog.indexOf('open b.db'));
  // Nothing connects between the new file opening and its own pass.
  expect(withoutDisconnects(mockLog.slice(mockLog.indexOf('open b.db')))).toEqual(['open b.db', 'pass', 'connect b.db']);
  expect(connectors).toHaveLength(2);
  expect(connectors[1]).not.toBe(connectors[0]);
});

it("another account's file open, or signed out: disconnected, never connected", async () => {
  const m = load();
  signIn(m, user('a', subscription(NOW + 600_000)), 'a.db');
  const { settle, deps } = start(m);
  await settle();
  expect(deps.connect).toHaveBeenCalledTimes(1);

  m.account.useAccount.setState({ user: null });
  await settle();
  expect(deps.disconnect).toHaveBeenCalled();
  expect(mockLog.at(-1)).toBe('disconnect');

  // Signed in as B with A's file still open.
  m.account.useAccount.setState({ user: user('b', subscription(NOW + 600_000)) });
  await settle();
  expect(deps.connect).toHaveBeenCalledTimes(1);
});

it('a lapse disconnects and keeps the rows and the queue; a renewal reconnects and the queue uploads', async () => {
  const m = load();
  signIn(m, user('a', subscription(NOW + 600_000)), 'a.db');
  await seedFixtures(db(m));
  const { settle, connectors, uploaded } = start(m);
  await settle();
  await insertRows(db(m), 'missions', [{ id: MISSION, name: 'After', created_at: 1, updated_at: 1 }]);
  const missions = await count(db(m), 'SELECT id FROM missions');
  const queued = await count(db(m), 'SELECT id FROM ps_crud');
  expect(queued).toBeGreaterThan(0);

  clockAhead = 700_000;
  await settle();

  expect(mockLog.at(-1)).toBe('disconnect');
  expect(await count(db(m), 'SELECT id FROM missions')).toBe(missions);
  expect(await count(db(m), 'SELECT id FROM ps_crud')).toBe(queued);

  m.account.useAccount.setState({ user: user('a', subscription(NOW + 900_000)) });
  await settle();
  expect(mockLog.at(-1)).toBe('connect a.db');

  // The SDK uploads the queue through the new connector, then reports the round done.
  const ps = mockSql.sqlTestPowerSync(mockFiles.get('a.db')!);
  for (let i = 0; i <= queued && (await count(db(m), 'SELECT id FROM ps_crud')) > 0; i++) await connectors[1].uploadData(ps);
  expect(await count(db(m), 'SELECT id FROM ps_crud')).toBe(0);
  expect(await count(db(m), 'SELECT id FROM inactive_local_missions')).toBeGreaterThan(0);
  uploaded[1]();
  await new Promise((resolve) => setTimeout(resolve, 50));
  // Every copy confirmed: the originals are gone.
  expect(await count(db(m), 'SELECT id FROM inactive_local_missions')).toBe(0);
});

it('runs again when the subscription ends, and disconnects', async () => {
  const m = load();
  signIn(m, user('a', subscription(Date.now() + 400)), 'a.db');
  const { settle } = start(m);
  await settle();
  expect(mockLog.at(-1)).toBe('connect a.db');

  // Nothing else happens: the timer at the end of the subscription runs it.
  for (let waited = 0; mockLog.at(-1) !== 'disconnect' && waited < 3000; waited += 50) await new Promise((resolve) => setTimeout(resolve, 50));
  expect(mockLog.at(-1)).toBe('disconnect');
});

it('a pass refused for lack of a subscription disconnects and refreshes the account', async () => {
  const m = load();
  signIn(m, user('a', subscription(NOW + 600_000)), 'a.db');
  const { settle, connectors, deps } = start(m);
  await settle();

  answers['/api/v1/sync/token/'] = () => refusal(403, 'subscription_required');
  expect(await connectors[0].fetchCredentials()).toBeNull();
  await settle();

  expect(mockLog.at(-1)).toBe('disconnect');
  expect(deps.refreshMe).toHaveBeenCalledTimes(1);
  // The phone still believes the subscription: it doesn't try again until that changes.
  m.account.useAccount.setState({ user: user('a', subscription(NOW + 600_000)) });
  await settle();
  expect(deps.connect).toHaveBeenCalledTimes(1);
  // A renewed one connects.
  m.account.useAccount.setState({ user: user('a', subscription(NOW + 900_000)) });
  await settle();
  expect(deps.connect).toHaveBeenCalledTimes(2);
});

it('a row the server would refuse keeps the file local and says how to fix it; once fixed, the next run switches', async () => {
  const m = load();
  signIn(m, user('a', subscription(NOW + 600_000)), 'a.db');
  await insertRows(db(m), 'missions', [{ id: MISSION, name: 'Alpha', created_at: 1, updated_at: 1 }]);
  await insertRows(db(m), 'map_items', [
    { id: ITEM, mission_id: MISSION, kind: 'line', geometry: '{"type":"LineString","coordinates":[]}', name: 'x'.repeat(300), created_at: 1, updated_at: 1 },
  ]);
  const { settle, deps } = start(m);
  await settle();

  expect(deps.connect).not.toHaveBeenCalled();
  expect(m.syncedFiles.isFileSynced('a.db')).toBe(false);
  expect(await db(m).getAll('SELECT id, code, field FROM sync_problems')).toEqual([{ id: ITEM, code: 'too_long', field: 'name' }]);
  expect(toast(m)).toMatchObject({ kind: 'error', message: `The line "${'x'.repeat(300)}" in "Alpha" has a name over 256 characters.`, detail: 'Shorten its name to sync it.' });

  // Run again for the same reason: not shown twice.
  m.toast.useToast.setState({ toast: null });
  m.account.useAccount.setState({ user: user('a', subscription(NOW + 600_000)) });
  await settle();
  expect(toast(m)).toBeNull();

  await db(m).execute('UPDATE map_items SET name = ? WHERE id = ?', ['North ridge', ITEM]);
  await m.controller.syncOnForeground();

  expect(m.syncedFiles.isFileSynced('a.db')).toBe(true);
  expect(deps.connect).toHaveBeenCalledTimes(1);
  expect(await count(db(m), 'SELECT id FROM sync_problems')).toBe(0);
  expect(await count(db(m), 'SELECT id FROM map_items')).toBe(1);
});

it('several problems: the first one, and how many more are in Activity', async () => {
  const m = load();
  signIn(m, user('a', subscription(NOW + 600_000)), 'a.db');
  await insertRows(db(m), 'missions', [{ id: MISSION, name: 'y'.repeat(300), created_at: 1, updated_at: 1 }]);
  await insertRows(db(m), 'map_items', [{ id: ITEM, mission_id: MISSION, kind: 'point', geometry: 'not json', name: 'P', created_at: 1, updated_at: 1 }]);
  const { settle } = start(m);
  await settle();

  expect(toast(m)?.detail).toBe('Shorten its name to sync it. And 1 more in Activity.');
});

it('sync unavailable on the server: no toast, and no further runs until the app is back in the foreground', async () => {
  const m = load();
  answers['/api/v1/sync/token/'] = () => refusal(503, 'sync_unavailable');
  signIn(m, user('a', subscription(NOW + 600_000)), 'a.db');
  const { settle, deps } = start(m);
  await settle();
  expect(withoutDisconnects(mockLog)).toEqual(['open a.db', 'pass']);

  m.account.useAccount.setState({ user: user('a', subscription(NOW + 900_000)) });
  await settle();
  expect(mockLog.filter((e) => e === 'pass')).toHaveLength(1);
  expect(toast(m)).toBeNull();
  expect(deps.connect).not.toHaveBeenCalled();

  answers['/api/v1/sync/token/'] = () => json(200, pass());
  await m.controller.syncOnForeground();
  expect(mockLog.at(-1)).toBe('connect a.db');
});

it('offline for the pass: nothing switches or connects, and the next run tries again', async () => {
  const m = load();
  answers['/api/v1/sync/token/'] = () => Promise.reject(new TypeError('Network request failed'));
  jest.spyOn(console, 'warn').mockImplementation(() => {});
  signIn(m, user('a', subscription(NOW + 600_000)), 'a.db');
  const { settle, deps } = start(m);
  await settle();
  expect(deps.connect).not.toHaveBeenCalled();
  expect(m.syncedFiles.isFileSynced('a.db')).toBe(false);

  answers['/api/v1/sync/token/'] = () => json(200, pass());
  await m.controller.syncOnForeground();
  expect(deps.connect).toHaveBeenCalledTimes(1);
});

it('a build without an API URL never asks for a pass, connects or shows anything', async () => {
  process.env.EXPO_PUBLIC_API_URL = '';
  const m = load();
  signIn(m, user('a', subscription(NOW + 600_000)), 'a.db');
  const { settle, deps } = start(m);
  await settle();
  await m.controller.syncOnForeground();

  expect(fetchMock).not.toHaveBeenCalled();
  expect(deps.connect).not.toHaveBeenCalled();
  expect(toast(m)).toBeNull();
});

it('changes the server refused after upload: one toast naming the item and the fix', async () => {
  const m = load();
  signIn(m, user('a', subscription(NOW + 600_000)), 'a.db');
  await insertRows(db(m), 'missions', [{ id: MISSION, name: 'Alpha', created_at: 1, updated_at: 1 }]);
  const { settle, connectors } = start(m);
  await settle();
  const ps = mockSql.sqlTestPowerSync(mockFiles.get('a.db')!);
  await connectors[0].uploadData(ps);
  await insertRows(db(m), 'map_items', [{ id: ITEM, mission_id: MISSION, kind: 'line', geometry: '{}', name: 'Ridge', created_at: 1, updated_at: 1 }]);
  await db(m).execute("UPDATE missions SET name = 'Alpha 2' WHERE id = ?", [MISSION]);

  answers['/api/v1/sync/upload/'] = () => json(422, { code: 'row_deleted', detail: 'Gone.', data: { index: 0 } });
  await connectors[0].uploadData(ps);
  await new Promise((resolve) => setTimeout(resolve, 50));

  expect(toast(m)).toMatchObject({ kind: 'error', message: 'Your change to "Ridge" wasn\'t saved: someone deleted it.', detail: 'Add it again if you still need it.' });
});

describe('missions not copied yet are copied whether or not the file can sync now', () => {
  it.each([
    ['signed out', () => null],
    ['subscription expired', () => user('a', subscription(NOW - 1))],
  ])('%s: every mission of a file whose copy was cut short is visible', async (_, signedIn) => {
    const m = load();
    signIn(m, user('a', subscription(NOW + 600_000)), 'a.db');
    const rows = await seedFixtures(db(m));
    // The app died right after the switch, then the account was signed out or its subscription ended.
    await m.appDatabase.switchOpenFileToSynced('a.db');
    expect(await count(db(m), 'SELECT id FROM missions')).toBe(0);
    m.account.useAccount.setState({ user: signedIn() });

    const { settle, deps } = start(m);
    await settle();

    expect(deps.connect).not.toHaveBeenCalled();
    // No pass asked for (a lapsed account's departures still are).
    expect(fetchMock.mock.calls.map(([input]) => new URL((input as Request).url).pathname).filter((p) => p !== '/api/v1/departures/')).toEqual([]);
    expect(await count(db(m), 'SELECT id FROM missions')).toBe(rows.missions.length);
    expect(await count(db(m), 'SELECT id FROM map_items')).toBe(rows.map_items.length);
  });
});

it('the switch copies every mission before open screens are told to re-read', async () => {
  const m = load();
  signIn(m, user('a', subscription(NOW + 600_000)), 'a.db');
  const rows = await seedFixtures(db(m));
  const seen: Promise<number>[] = [];
  m.appDatabase.onAppDatabaseChange(() => seen.push(count(db(m), 'SELECT id FROM missions')));

  const { settle } = start(m);
  await settle();

  expect(seen.length).toBeGreaterThan(0);
  expect(await seen[0]).toBe(rows.missions.length);
});

it("a connector whose file's account is signed out neither asks for a pass nor uploads", async () => {
  const m = load();
  signIn(m, user('a', subscription(NOW + 600_000)), 'a.db');
  await insertRows(db(m), 'missions', [{ id: MISSION, name: 'Alpha', created_at: 1, updated_at: 1 }]);
  const { settle, connectors } = start(m);
  await settle();
  m.account.useAccount.setState({ user: null });
  await settle();
  fetchMock.mockClear();

  expect(await connectors[0].fetchCredentials()).toBeNull();
  await expect(connectors[0].uploadData(mockSql.sqlTestPowerSync(mockFiles.get('a.db')!))).rejects.toThrow();
  expect(fetchMock).not.toHaveBeenCalled();
});

it('after a round of uploads, problems of rows gone since are dropped, so their originals can clear', async () => {
  const m = load();
  signIn(m, user('a', subscription(NOW + 600_000)), 'a.db');
  await seedFixtures(db(m));
  const { settle, uploaded } = start(m);
  await settle();
  await emptyUploadQueue(mockFiles.get('a.db')!);
  const [gone] = await db(m).getAll<{ id: string; mission_id: string }>('SELECT id, mission_id FROM map_items ORDER BY id LIMIT 1');
  await db(m).execute('INSERT INTO sync_problems (id, table_name, mission_id, code, field, created_at) VALUES (?, ?, ?, ?, ?, ?)', [
    gone.id,
    'map_items',
    gone.mission_id,
    'row_deleted',
    null,
    1,
  ]);
  await db(m).execute('DELETE FROM map_items WHERE id = ?', [gone.id]);
  await emptyUploadQueue(mockFiles.get('a.db')!);

  uploaded[0]();
  await new Promise((resolve) => setTimeout(resolve, 100));

  expect(await count(db(m), 'SELECT id FROM sync_problems')).toBe(0);
  expect(await count(db(m), 'SELECT id FROM inactive_local_missions')).toBe(0);
});

it('stopped for Fresh install: disconnects, and nothing connects again until the app reloads', async () => {
  const m = load();
  signIn(m, user('a', subscription(NOW + 600_000)), 'a.db');
  const { settle, deps } = start(m);
  await settle();
  expect(deps.connect).toHaveBeenCalledTimes(1);

  await m.controller.stopSyncUntilReload();
  expect(mockLog.at(-1)).toBe('disconnect');
  m.account.useAccount.setState({ user: user('a', subscription(NOW + 900_000)) });
  await settle();
  await m.controller.syncOnForeground();

  expect(deps.connect).toHaveBeenCalledTimes(1);
});


describe('edits set aside as made while lapsed', () => {
  const CACHED = '2026-10-01T00:00:00Z';
  const FRESH = '2026-11-20T10:00:00Z';
  const lapsedCopy = (endedAt: string) => copyId('lapsed', 'PUB-a', MISSION, lapseGeneration(endedAt));

  /** Signed in with `/me` last saying the subscription ended at CACHED; an edit to Alpha the server sets aside as lapsed. */
  async function lapsedUpload(refreshMe: (m: Modules) => Promise<void>) {
    const m = load();
    signIn(m, { ...user('a', subscription(NOW + 600_000)), subscription_ended_at: CACHED }, 'a.db');
    await insertRows(db(m), 'missions', [{ id: MISSION, name: 'Alpha', created_at: 1, updated_at: 1 }]);
    const { settle, connectors, deps } = start(m);
    deps.refreshMe.mockImplementation(() => refreshMe(m));
    await settle();
    const ps = mockSql.sqlTestPowerSync(mockFiles.get('a.db')!);
    await connectors[0].uploadData(ps);
    await db(m).execute("UPDATE missions SET name = 'Alpha 2' WHERE id = ?", [MISSION]);
    answers['/api/v1/sync/upload/'] = () => json(200, { set_aside: [{ index: 0, reason: 'edited_while_lapsed' }] });
    await connectors[0].uploadData(ps);
    return { m, deps };
  }

  it('/me is asked for first: the copy is for the lapse it says now', async () => {
    const { m, deps } = await lapsedUpload(async (mm) => {
      const current = mm.account.useAccount.getState().user!;
      mm.account.useAccount.setState({ user: { ...current, subscription_ended_at: FRESH } });
    });

    expect(deps.refreshMe).toHaveBeenCalled();
    expect(await count(db(m), `SELECT id FROM missions WHERE id = '${await lapsedCopy(FRESH)}'`)).toBe(1);
    expect(await count(db(m), `SELECT id FROM missions WHERE id = '${await lapsedCopy(CACHED)}'`)).toBe(0);
  });

  it("/me can't be asked for (offline): the copy is made anyway, for the lapse the phone knows", async () => {
    const warn = jest.spyOn(console, 'warn').mockImplementation(() => {});
    const { m, deps } = await lapsedUpload(async () => {
      throw new Error('offline');
    });

    expect(deps.refreshMe).toHaveBeenCalled();
    expect(await count(db(m), `SELECT id FROM missions WHERE id = '${await lapsedCopy(CACHED)}'`)).toBe(1);
    warn.mockRestore();
  });
});

describe('departures', () => {
  const calls = (path: string) => fetchMock.mock.calls.filter(([input]) => new URL((input as Request).url).pathname === path).length;
  async function until(check: () => boolean | Promise<boolean>) {
    const end = Date.now() + 4000;
    while (!(await check())) {
      if (Date.now() > end) throw new Error('timed out');
      await new Promise((r) => setTimeout(r, 10));
    }
  }

  it('are checked on start, once, and again on each foreground', async () => {
    const m = load();
    signIn(m, user('a', subscription(NOW + 600_000)), 'a.db');
    const { settle } = start(m);
    await settle();
    await settle();
    expect(calls('/api/v1/departures/')).toBe(1);

    await m.controller.syncOnForeground();
    expect(calls('/api/v1/departures/')).toBe(2);
  });

  it("are checked for a lapsed account's file too, which doesn't sync", async () => {
    const m = load();
    signIn(m, user('a', null), 'a.db');
    const { settle, deps } = start(m);
    await settle();
    expect(deps.connect).not.toHaveBeenCalled();
    expect(calls('/api/v1/departures/')).toBe(1);
  });

  it("a lapsed account's file keeps a departed mission hidden, whatever its frozen member row says", async () => {
    const m = load();
    signIn(m, user('a', null), 'a.db');
    await insertRows(db(m), 'missions', [{ id: MISSION, name: 'Op Northfield', created_at: 1, updated_at: 1 }]);
    await db(m).execute('INSERT INTO ps_data__synced_mission_members (id, data) VALUES (?, ?)', [
      'r-me',
      JSON.stringify({ mission_id: MISSION, public_id: 'PUB-a', callsign: 'ME', is_owner: 0, state: 'active', departure_reason: '', joined_at: '2026-11-01T00:00:00Z' }),
    ]);
    await db(m).execute('INSERT INTO departed_missions (id, mission_id, departed_at, created_at) VALUES (?, ?, ?, ?)', [MISSION, MISSION, '', 1]);
    let answered!: () => void;
    const done = new Promise<void>((r) => (answered = r));
    answers['/api/v1/departures/'] = () => {
      setTimeout(answered, 50);
      return json(200, []);
    };
    const { settle } = start(m);
    await settle();
    await done;

    expect(await count(db(m), 'SELECT id FROM departed_missions')).toBe(1);
  });

  it('a connected file copies and acknowledges a departing own row', async () => {
    const m = load();
    signIn(m, user('a', subscription(NOW + 600_000)), 'a.db');
    answers['/api/v1/departures/01111111-1111-4111-8111-111111111111/ack/'] = () => new Response(null, { status: 204 });
    const { settle } = start(m);
    await settle();

    const data = (d: Record<string, unknown>) => JSON.stringify(d);
    await db(m).execute('INSERT INTO ps_data__synced_missions (id, data) VALUES (?, ?)', [MISSION, data({ name: 'Op Northfield', created_at: 1, updated_at: 1 })]);
    await db(m).execute('INSERT INTO ps_data__synced_mission_members (id, data) VALUES (?, ?)', [
      'r-me',
      data({ mission_id: MISSION, public_id: 'PUB-a', callsign: 'ME', is_owner: 0, state: 'departing', departure_reason: 'removed', departure_token: '9b3f0c1e-0a51-4d7e-8f2a-5c6d7e8f9a0b', joined_at: '2026-11-01T00:00:00Z' }),
    ]);

    await until(() => calls('/api/v1/departures/01111111-1111-4111-8111-111111111111/ack/') === 1);
    expect(await count(db(m), "SELECT id FROM missions WHERE name = 'Op Northfield'")).toBe(2);
    expect(await count(db(m), 'SELECT id FROM departed_missions')).toBe(1);
  });
});
