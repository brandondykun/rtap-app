import Storage from 'expo-sqlite/kv-store';

import { placePoint } from '@/features/map-items/commands';
import { createMission } from '@/features/missions/commands';
import { snapshotFile } from '@/features/missions/snapshot-files';
import { PRESET_SIDCS } from '@/features/symbology/presets';
import type { AppDb } from '@/lib/db/app-db';
import { switchAppDatabase } from '@/lib/db/app-database';
import { createPowerSyncAppDb } from '@/lib/db/powersync-db';
import { Tables } from '@/lib/db/schema';
import { markFileSynced } from '@/lib/db/synced-files';
import { makeTestContext } from '@/lib/db/test-database';
import { DEFAULT_ACCOUNT, useAccount } from '@/stores/account';
import { DEFAULT_MY_LOCATION, useMyLocation } from '@/stores/my-location';
import { DEFAULT_PHONE_ACCOUNTS, usePhoneAccounts, type PhoneAccount } from '@/stores/phone-accounts';
import { DEFAULT_PROFILE, useProfile } from '@/stores/profile';
import { DEFAULT_SETTINGS, useSettings } from '@/stores/settings';

import { freshInstall } from './fresh-install';

// One real test database per file name; the app's open file, switched as the app would.
const mockFiles = { open: 'rtap.db', dbs: new Map<string, AppDb>(), closed: [] as string[] };
const mockDbOf = (file: string): AppDb => {
  if (!mockFiles.dbs.has(file)) mockFiles.dbs.set(file, (jest.requireActual('@/lib/db/test-database') as typeof import('@/lib/db/test-database')).createTestDatabase());
  return mockFiles.dbs.get(file)!;
};
jest.mock('@/lib/db/app-database', () => ({
  DEFAULT_DB_FILE: 'rtap.db',
  getOpenDatabaseFile: () => mockFiles.open,
  getAppDatabase: () => mockDbOf(mockFiles.open),
  switchAppDatabase: jest.fn(async (file: string) => {
    mockFiles.open = file;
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
  files.clear();
  jest.mocked(switchAppDatabase).mockClear();
  jest.mocked(createPowerSyncAppDb).mockClear();
  Storage.removeItemSync('synced-files');
});

it('clears every account file on the phone, leaving rtap.db open, and deletes the thumbnails', async () => {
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

it('opens a file that syncs with the synced schema', async () => {
  markFileSynced('rtap-u3.db');
  usePhoneAccounts.setState({ accounts: [entry(1, 'rtap.db'), entry(2, 'rtap-u2.db'), entry(3, 'rtap-u3.db'), entry(4, 'rtap-u4.db')], openUserId: 'u2' });

  await freshInstall();

  expect(jest.mocked(createPowerSyncAppDb).mock.calls).toEqual([
    ['rtap-u3.db', { synced: true }],
    ['rtap-u4.db', { synced: false }],
  ]);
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
    user: { id: 'u1', email: 'u1@x.test', email_confirmed: true, public_id: 'P1', preferred_callsign: 'C1', date_joined: '2026-11-19T00:00:00Z', subscription: null },
    pendingCallsigns: { u1: 'X' },
    accountsNote: 'done',
    sessionEndedNotice: true,
  });
  useProfile.setState({ callsign: 'GHOST', callsignPrompted: true, landingSeen: true });
  useSettings.setState({ showZoomButtons: false, terrain3d: true, showMgrsGrid: true });
  useMyLocation.setState({ source: 'manual', manual: { lat: 1, lon: 2 }, offNoticeClosed: true, devFakeGps: true });

  await freshInstall();

  expect(secureStore.__store.size).toBe(0);
  expect(useAccount.getState()).toMatchObject(DEFAULT_ACCOUNT);
  expect(usePhoneAccounts.getState()).toMatchObject(DEFAULT_PHONE_ACCOUNTS);
  expect(useProfile.getState()).toMatchObject(DEFAULT_PROFILE);
  expect(useSettings.getState()).toMatchObject(DEFAULT_SETTINGS);
  expect(useMyLocation.getState()).toMatchObject(DEFAULT_MY_LOCATION);
});
