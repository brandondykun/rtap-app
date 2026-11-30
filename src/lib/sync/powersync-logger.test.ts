import { LogLevels, type LogRecord } from '@powersync/common';

import { OfflineError } from '@/lib/api/errors';

import { quietOffline } from './powersync-logger';

function logged(record: LogRecord): LogRecord[] {
  const out: LogRecord[] = [];
  quietOffline({ log: (r) => out.push(r) }).log(record);
  return out;
}

describe('quietOffline', () => {
  it.each([
    ['Android, the network gone', 'Software caused connection abort'],
    ['iOS, the network gone', 'The network connection was lost.'],
    ['iOS, offline', 'The Internet connection appears to be offline.'],
    ['React Native, offline', 'Network request failed'],
    ['a timeout', 'The request timed out.'],
    ['Android, the server out of reach', 'fetch failed: java.net.ConnectException: Failed to connect to /10.0.0.190:8090'],
    ['Android, no DNS', 'Unable to resolve host "sync.example.com": No address associated with hostname'],
    ['iOS, the server out of reach', 'Could not connect to the server.'],
    ['an expired pass, renewed on the next try', 'HTTP unauthorized: {"error":{"code":"PSYNC_S2103","status":401,"description":"JWT has expired"}}'],
  ])('logs a sync error from %s as info: in the terminal, not a pop-up', (_, message) => {
    expect(logged({ level: LogLevels.error, message: 'Sync error', error: new Error(message) })).toEqual([
      { level: LogLevels.info, message: 'Sync error', error: new Error(message) },
    ]);
  });

  it("logs the API client's OfflineError (a sign-in refresh that couldn't reach the server) as info", () => {
    expect(logged({ level: LogLevels.error, message: 'Sync error', error: new OfflineError() })[0].level).toBe(LogLevels.info);
  });

  it('keeps an error that only says offline, but is something else, an error', () => {
    const record = { level: LogLevels.error, message: 'Sync error', error: new Error('offline') };
    expect(logged(record)).toEqual([record]);
  });

  it('reads the message of an error that is only text', () => {
    expect(logged({ level: LogLevels.error, message: 'Sync error', error: 'Network request failed' })[0].level).toBe(LogLevels.info);
  });

  it('keeps any other error an error', () => {
    const record = { level: LogLevels.error, message: 'Sync error', error: new Error('Unexpected token < in JSON') };
    expect(logged(record)).toEqual([record]);
  });

  it('passes on what is not an error as it is', () => {
    const record = { level: LogLevels.info, message: 'Could not apply checkpoint due to local data.' };
    expect(logged(record)).toEqual([record]);
  });

  it('keeps a refused pass that is not an expiry an error', () => {
    const record = { level: LogLevels.error, message: 'Sync error', error: new Error('HTTP unauthorized: {"error":{"code":"PSYNC_S2101"}}') };
    expect(logged(record)).toEqual([record]);
  });
});
