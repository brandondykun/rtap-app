import { createConsoleLogger, LogLevels, type PowerSyncLogger } from '@powersync/common';

/**
 * What a sync connection meets in normal use and recovers from by itself: the network gone or cut, or the server out of
 * reach (each platform words it its own way), a timeout, or a pass that expired while the app was away (PowerSync fetches
 * a new one and tries again).
 */
const EXPECTED = [
  /software caused connection abort/i,
  /network connection was lost/i,
  /internet connection appears to be offline/i,
  /network request failed/i,
  /timed out/i,
  // The server out of reach: no route to it (on mobile data, a dev server on the home network), or no DNS.
  /failed to connect/i,
  /could not connect to the server/i,
  /unable to resolve host/i,
  /PSYNC_S2103/, // JWT has expired
];

/**
 * The API client's own offline errors: the sign-in needed refreshing before a pass and the refresh couldn't reach the
 * server (`OfflineError`, message "offline"). Matched by name, since "offline" alone is too short to match on.
 */
const EXPECTED_NAMES = new Set(['OfflineError']);

function messageOf(error: unknown): string {
  if (error instanceof Error) return error.message;
  return typeof error === 'string' ? error : '';
}

/**
 * PowerSync's logger with its expected offline errors logged as info: still in the terminal, but not a development
 * build's error pop-up every 5 seconds while the phone is offline. Any other error stays an error.
 */
export function quietOffline(base: PowerSyncLogger = createConsoleLogger()): PowerSyncLogger {
  return {
    log(record) {
      const named = record.error instanceof Error && EXPECTED_NAMES.has(record.error.name);
      const expected = record.level >= LogLevels.error && (named || EXPECTED.some((pattern) => pattern.test(messageOf(record.error))));
      base.log(expected ? { ...record, level: LogLevels.info } : record);
    },
  };
}
