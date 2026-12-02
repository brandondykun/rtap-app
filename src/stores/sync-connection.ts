import { create } from 'zustand';

/**
 * Whether the open file's sync connection is up right now (PowerSync's `connected`), set by the sync controller. False
 * while connecting, offline, or not syncing at all. Not saved: it starts false each launch.
 *
 * `caughtUp`: up, and a download has finished since it came up, so what's synced is the server's latest (false again
 * once the connection drops). `waitingSince`: when the app last came to the foreground (or launched): how long it has
 * been waiting to catch up.
 */
export const useSyncConnection = create<{ connected: boolean; caughtUp: boolean; waitingSince: number }>(() => ({
  connected: false,
  caughtUp: false,
  waitingSince: Date.now(),
}));
