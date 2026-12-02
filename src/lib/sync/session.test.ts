import type { PowerSyncBackendConnector } from '@powersync/common';

import { connectOpenFile, disconnectSync } from './session';

type Listener = { statusChanged?: (status: { uploading: boolean; connected: boolean; lastSyncedAt?: Date }) => void };
type FakePowerSync = { file: string; log: string[]; listeners: Set<Listener>; connect: jest.Mock; disconnect: jest.Mock; registerListener: jest.Mock };

const log: string[] = [];
const mockFiles: { open: FakePowerSync | null } = { open: null };

function fakePowerSync(file: string): FakePowerSync {
  const listeners = new Set<Listener>();
  return {
    file,
    log,
    listeners,
    connect: jest.fn(async () => {
      log.push(`connect ${file}`);
    }),
    disconnect: jest.fn(async () => {
      log.push(`disconnect ${file}`);
    }),
    registerListener: jest.fn((listener: Listener) => {
      listeners.add(listener);
      return () => listeners.delete(listener);
    }),
  };
}

jest.mock('@/lib/db/app-database', () => ({
  getOpenDatabaseFile: () => mockFiles.open?.file,
  getOpenPowerSync: () => mockFiles.open,
}));

const connector = {} as PowerSyncBackendConnector;
const status = (ps: FakePowerSync, uploading: boolean, connected = true, lastSyncedAt?: Date) =>
  ps.listeners.forEach((l) => l.statusChanged?.({ uploading, connected, lastSyncedAt }));

beforeEach(async () => {
  await disconnectSync();
  log.length = 0;
});

it('connects the open file and calls back each time an upload round ends', async () => {
  const ps = fakePowerSync('a.db');
  mockFiles.open = ps;
  const onUploaded = jest.fn();

  expect(await connectOpenFile('a.db', connector, onUploaded)).toBe(true);
  expect(ps.connect).toHaveBeenCalledWith(connector);

  status(ps, false);
  expect(onUploaded).not.toHaveBeenCalled();
  status(ps, true);
  status(ps, true);
  status(ps, false);
  expect(onUploaded).toHaveBeenCalledTimes(1);
});

it('tells each time the connection comes up or goes down, and down on disconnect', async () => {
  const ps = fakePowerSync('a.db');
  mockFiles.open = ps;
  const onConnection = jest.fn();
  await connectOpenFile('a.db', connector, jest.fn(), onConnection);
  status(ps, false, true);
  status(ps, true, true);
  status(ps, false, false);
  status(ps, false, true);
  await disconnectSync();
  // Each change once, and down on disconnect.
  expect(onConnection.mock.calls).toEqual([
    [true, false],
    [false, false],
    [true, false],
    [false, false],
  ]);
});

it('tells once the connection has caught up: a download finished since it came up', async () => {
  const ps = fakePowerSync('a.db');
  mockFiles.open = ps;
  const onConnection = jest.fn();
  await connectOpenFile('a.db', connector, jest.fn(), onConnection);
  // Last synced long ago (before a while in the background): not caught up.
  status(ps, false, true, new Date(Date.now() - 60 * 60_000));
  expect(onConnection.mock.calls).toEqual([[true, false]]);
  status(ps, false, true, new Date());
  status(ps, false, true, new Date());
  expect(onConnection.mock.calls).toEqual([
    [true, false],
    [true, true],
  ]);
});

it('does not connect a file that is not open', async () => {
  mockFiles.open = fakePowerSync('b.db');
  expect(await connectOpenFile('a.db', connector, jest.fn())).toBe(false);
  expect(log).toEqual([]);
});

it('disconnects the file it connected, and stops listening to it', async () => {
  const ps = fakePowerSync('a.db');
  mockFiles.open = ps;
  const onUploaded = jest.fn();
  await connectOpenFile('a.db', connector, onUploaded);

  // The open file changed meanwhile: the connected one is still the one disconnected.
  mockFiles.open = fakePowerSync('b.db');
  await disconnectSync();

  expect(log).toEqual(['connect a.db', 'disconnect a.db']);
  expect(ps.listeners.size).toBe(0);
  // Nothing connected: nothing to do.
  await disconnectSync();
  expect(log).toEqual(['connect a.db', 'disconnect a.db']);
});

it('a disconnect made while connecting still disconnects', async () => {
  const ps = fakePowerSync('a.db');
  mockFiles.open = ps;
  let finish!: () => void;
  ps.connect.mockImplementationOnce(
    () =>
      new Promise<void>((resolve) => {
        finish = resolve;
      }),
  );

  const connecting = connectOpenFile('a.db', connector, jest.fn());
  await disconnectSync();
  finish();
  await connecting;

  expect(ps.disconnect).toHaveBeenCalledTimes(1);
});
