import Storage from 'expo-sqlite/kv-store';

import { placePoint } from '@/features/map-items/commands';
import { createMission } from '@/features/missions/commands';
import { snapshotFile } from '@/features/missions/snapshot-files';
import { PRESET_SIDCS } from '@/features/symbology/presets';
import type { AppDb } from '@/lib/db/app-db';
import { deleteDatabaseFile, switchAppDatabase } from '@/lib/db/app-database';
import { createPowerSyncAppDb } from '@/lib/db/powersync-db';
import { Tables } from '@/lib/db/schema';
import { isFileSynced, markFileSynced } from '@/lib/db/synced-files';
import { makeTestContext } from '@/lib/db/test-database';
import { DEFAULT_ACCOUNT, useAccount } from '@/stores/account';
import { DEFAULT_MY_LOCATION, useMyLocation } from '@/stores/my-location';
import { DEFAULT_PHONE_ACCOUNTS, usePhoneAccounts, type PhoneAccount } from '@/stores/phone-accounts';
import { DEFAULT_PROFILE, useProfile } from '@/stores/profile';
import { DEFAULT_SETTINGS, useSettings } from '@/stores/settings';
import { DEFAULT_TERMS, useTerms } from '@/stores/terms';

import { freshInstall } from './fresh-install';

// One real test database per file name; the app's open file, switched as the app would.
const mockFiles = { open: 'rtap.db', dbs: new Map<string, AppDb>(), closed: [] as string[], log: [] as string[] };
const mockDbOf = (file: string): AppDb => {
  if (!mockFiles.dbs.has(file)) mockFiles.dbs.set(file, (jest.requireActual('@/lib/db/test-database') as typeof import('@/lib/db/test-database')).createTestDatabase());
  return mockFiles.dbs.get(file)!;
};
jest.mock('@/lib/db/app-database', () => ({
  DEFAULT_DB_FILE: 'rtap.db',
  getOpenDatabaseFile: () => mockFiles.open,
  getAppDatabase: () => mockDbOf(mockFiles.open),
  switchAppDatabase: jest.fn(async (file: string) => {
    mockFiles.log.push(`switch ${file}`);
    mockFiles.open = file;
  }),
  // As the real one: an open file closes and rtap.db opens in its place; the file is gone and no longer syncs.
  deleteDatabaseFile: jest.fn(async (file: string) => {
    mockFiles.log.push(`delete ${file}`);
    if (mockFiles.open === file) mockFiles.open = 'rtap.db';
    mockFiles.dbs.delete(file);
    (jest.requireActual('@/lib/db/synced-files') as typeof import('@/lib/db/synced-files')).forgetFileSynced(file);
  }),
}));
jest.mock('@/features/sync/sync-controller', () => ({
  stopSyncUntilReload: jest.fn(async () => {
    mockFiles.log.push('stop sync');
  }),
}));
jest.mock('@/lib/db/powersync-db', () => ({
  createPowerSyncAppDb: jest.fn((file: string) => ({ db: mockDbOf(file), close: jest.fn(async () => void mockFiles.closed.push(file)) })),
}));

const files = (jest.requireMock('expo-file-system') as { __files: Set<string> }).__files;
const secureStore = jest.requireMock('expo-secure-store') as { __store: Map<string, string> };

const entry = (n: number, file: string): PhoneAccount => ({ userId: `u${n}`, publicId: `P${n}`, callsign: `C${n}`, email: `u${n}@x.test`, file });

async function seedFile(file: string): Promise<void> {
  const ctx = makeTestContext(mockDbOf(file));
  const m = await createMission(ctx, { name: `M ${file}` });
  if (!m.ok) throw new Error(m.message);
  await placePoint(ctx, { missionId: m.value.id, coord: { lat: 1, lon: 2 }, sidc: PRESET_SIDCS[0], name: 'P-1' });
  snapshotFile(m.value.id, 1).write('jpg');
}

async function rowCount(db: AppDb): Promise<number> {
  let total = 0;
  for (const table of Object.values(Tables)) total += (await db.getOptional<{ n: number }>(`SELECT COUNT(*) AS n FROM ${table}`))!.n;
  return total;
}

beforeEach(() => {
  mockFiles.open = 'rtap-u2.db';
  mockFiles.dbs.clear();
  mockFiles.closed = [];
  mockFiles.log = [];
  files.clear();
  jest.mocked(switchAppDatabase).mockClear();
  jest.mocked(deleteDatabaseFile).mockClear();
  jest.mocked(createPowerSyncAppDb).mockClear();
  Storage.removeItemSync('synced-files');
});

it('clears every account file on the device, leaving rtap.db open, and deletes the thumbnails', async () => {
  usePhoneAccounts.setState({ accounts: [entry(1, 'rtap.db'), entry(2, 'rtap-u2.db'), entry(3, 'rtap-u3.db')], openUserId: 'u2' });
  for (const f of ['rtap.db', 'rtap-u2.db', 'rtap-u3.db']) await seedFile(f);
  expect(files.size).toBe(3);

  await freshInstall();

  expect(switchAppDatabase).toHaveBeenCalledWith('rtap.db');
  expect(mockFiles.open).toBe('rtap.db');
  for (const f of ['rtap.db', 'rtap-u2.db', 'rtap-u3.db']) expect(await rowCount(mockDbOf(f))).toBe(0);
  // Files that aren't open are opened on their own and closed again; the open ones never twice.
  expect(jest.mocked(createPowerSyncAppDb).mock.calls.map(([f]) => f)).toEqual(['rtap-u3.db']);
  expect(mockFiles.closed).toEqual(['rtap-u3.db']);
  expect(files.size).toBe(0);
});

it('deletes rtap.db when it syncs and another file is open, then opens a new one', async () => {
  markFileSynced('rtap.db');
  usePhoneAccounts.setState({ accounts: [entry(1, 'rtap.db'), entry(2, 'rtap-u2.db')], openUserId: 'u2' });
  await seedFile('rtap-u2.db');

  await freshInstall();

  expect(mockFiles.log).toEqual(['stop sync', 'delete rtap.db', 'switch rtap.db']);
  expect(await rowCount(mockDbOf('rtap-u2.db'))).toBe(0);
  expect(mockFiles.open).toBe('rtap.db');
});

it('names a synced file it could not delete in failed, and keeps going', async () => {
  markFileSynced('rtap-u3.db');
  usePhoneAccounts.setState({ accounts: [entry(1, 'rtap.db'), entry(2, 'rtap-u2.db'), entry(3, 'rtap-u3.db'), entry(4, 'rtap-u4.db')], openUserId: 'u2' });
  await seedFile('rtap-u4.db');
  jest.mocked(deleteDatabaseFile).mockRejectedValueOnce(new Error("Couldn't delete rtap-u3.db: it is still there"));
  const spy = jest.spyOn(console, 'error').mockImplementation(() => {});

  expect(await freshInstall()).toEqual({ failed: ['rtap-u3.db'] });

  spy.mockRestore();
  expect(isFileSynced('rtap-u3.db')).toBe(true);
  expect(await rowCount(mockDbOf('rtap-u4.db'))).toBe(0);
});

it('stops sync before anything else', async () => {
  usePhoneAccounts.setState({ accounts: [entry(1, 'rtap.db'), entry(2, 'rtap-u2.db')], openUserId: 'u2' });
  markFileSynced('rtap-u2.db');
  await freshInstall();
  expect(mockFiles.log[0]).toBe('stop sync');
});

it('deletes the file of an account that syncs, as an uninstall would, never its rows one by one', async () => {
  markFileSynced('rtap-u3.db');
  usePhoneAccounts.setState({ accounts: [entry(1, 'rtap.db'), entry(2, 'rtap-u2.db'), entry(3, 'rtap-u3.db'), entry(4, 'rtap-u4.db')], openUserId: 'u2' });
  await seedFile('rtap-u3.db');
  const synced = mockDbOf('rtap-u3.db');

  await freshInstall();

  expect(deleteDatabaseFile).toHaveBeenCalledWith('rtap-u3.db');
  // Its rows were never deleted through the views (that would queue deletes for the server).
  expect(await rowCount(synced)).toBeGreaterThan(0);
  expect(isFileSynced('rtap-u3.db')).toBe(false);
  // Only the local file is opened on its own.
  expect(jest.mocked(createPowerSyncAppDb).mock.calls).toEqual([['rtap-u4.db', { synced: false }]]);
});

it('deletes the open file when it syncs, then leaves rtap.db open, emptied', async () => {
  markFileSynced('rtap-u2.db');
  usePhoneAccounts.setState({ accounts: [entry(1, 'rtap.db'), entry(2, 'rtap-u2.db')], openUserId: 'u2' });
  await seedFile('rtap-u2.db');
  await seedFile('rtap.db');
  const synced = mockDbOf('rtap-u2.db');

  await freshInstall();

  expect(mockFiles.log).toEqual(['stop sync', 'delete rtap-u2.db', 'switch rtap.db']);
  expect(await rowCount(synced)).toBeGreaterThan(0);
  expect(mockFiles.open).toBe('rtap.db');
  expect(await rowCount(mockDbOf('rtap.db'))).toBe(0);
});

it('deletes rtap.db when it syncs and is open (a new one opens in its place)', async () => {
  markFileSynced('rtap.db');
  mockFiles.open = 'rtap.db';
  usePhoneAccounts.setState({ accounts: [entry(1, 'rtap.db')], openUserId: 'u1' });
  await seedFile('rtap.db');

  await freshInstall();

  expect(mockFiles.log).toEqual(['stop sync', 'delete rtap.db']);
  expect(isFileSynced('rtap.db')).toBe(false);
  expect(mockFiles.open).toBe('rtap.db');
});

it('with no accounts, clears rtap.db', async () => {
  mockFiles.open = 'rtap.db';
  usePhoneAccounts.setState(DEFAULT_PHONE_ACCOUNTS);
  await seedFile('rtap.db');
  await freshInstall();
  expect(await rowCount(mockDbOf('rtap.db'))).toBe(0);
  expect(createPowerSyncAppDb).not.toHaveBeenCalled();
});

it('keeps going when one account file will not open', async () => {
  usePhoneAccounts.setState({ accounts: [entry(1, 'rtap.db'), entry(2, 'rtap-u2.db'), entry(3, 'rtap-bad.db'), entry(4, 'rtap-u4.db')], openUserId: 'u2' });
  await seedFile('rtap-u4.db');
  jest.mocked(createPowerSyncAppDb).mockImplementationOnce(() => {
    throw new Error('cannot open');
  });
  const spy = jest.spyOn(console, 'error').mockImplementation(() => {});
  const r = await freshInstall();
  spy.mockRestore();
  expect(r).toEqual({ failed: ['rtap-bad.db'] });
  expect(await rowCount(mockDbOf('rtap-u4.db'))).toBe(0);
  expect(usePhoneAccounts.getState().accounts).toEqual([]);
});

it('forgets the tokens and resets every persisted store to its defaults', async () => {
  usePhoneAccounts.setState({ accounts: [entry(1, 'rtap.db')], openUserId: 'u1' });
  mockFiles.open = 'rtap.db';
  secureStore.__store.set('auth.access', '{}');
  secureStore.__store.set('auth.refresh', '{}');
  useAccount.setState({
    user: { id: 'u1', email: 'u1@x.test', email_confirmed: true, needs_terms: false, public_id: 'P1', preferred_callsign: 'C1', date_joined: '2026-11-19T00:00:00Z', subscription: null, subscription_ended_at: null, op_passes: [], live_locations: false, max_hosted_missions: 100 },
    pendingCallsigns: { u1: 'X' },
    accountsNote: 'done',
    sessionEndedNotice: true,
  });
  useProfile.setState({ callsign: 'GHOST', callsignPrompted: true, landingSeen: true });
  useSettings.setState({ showZoomButtons: false, terrain3d: true, showMgrsGrid: true });
  useMyLocation.setState({ source: 'manual', manual: { lat: 1, lon: 2 }, offNoticeClosed: true, devFakeGps: true });
  useTerms.setState({ agreed: { terms: '2026-11-11', privacy: '2026-11-11' }, latest: null });

  await freshInstall();

  expect(secureStore.__store.size).toBe(0);
  expect(useAccount.getState()).toMatchObject(DEFAULT_ACCOUNT);
  expect(usePhoneAccounts.getState()).toMatchObject(DEFAULT_PHONE_ACCOUNTS);
  expect(useProfile.getState()).toMatchObject(DEFAULT_PROFILE);
  expect(useSettings.getState()).toMatchObject(DEFAULT_SETTINGS);
  expect(useMyLocation.getState()).toMatchObject(DEFAULT_MY_LOCATION);
  expect(useTerms.getState()).toMatchObject(DEFAULT_TERMS);
});

it('with a first run, puts the stores straight to after it: the welcome and the Terms never read as not done on the way', async () => {
  useProfile.setState({ callsign: 'GHOST', callsignPrompted: true, landingSeen: true });
  useTerms.setState({ agreed: { terms: '2026-11-11', privacy: '2026-11-11' }, latest: null });
  useSettings.setState({ showZoomButtons: false });
  const landingSeen: boolean[] = [];
  const agreed: unknown[] = [];
  const stopProfile = useProfile.subscribe((s) => landingSeen.push(s.landingSeen));
  const stopTerms = useTerms.subscribe((s) => agreed.push(s.agreed));

  await freshInstall({ latest: null, callsign: 'viper 2' });
  stopProfile();
  stopTerms();

  // The start screen sends a device whose welcome isn't seen to the welcome, taking the reset's screen away.
  expect(landingSeen).not.toContain(false);
  expect(agreed).not.toContain(null);
  expect(useProfile.getState()).toMatchObject({ callsign: 'VIPER 2', callsignPrompted: true, landingSeen: true });
  expect(useTerms.getState().agreed).not.toBeNull();
  expect(useAccount.getState()).toMatchObject({ ...DEFAULT_ACCOUNT, accountsNote: 'done' });
  expect(useSettings.getState()).toMatchObject(DEFAULT_SETTINGS);
});
