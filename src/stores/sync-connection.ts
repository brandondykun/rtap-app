import { create } from 'zustand';

/**
 * Whether the open file's sync connection is up right now (PowerSync's `connected`), set by the sync controller. False
 * while connecting, offline, or not syncing at all. Not saved: it starts false each launch.
 */
export const useSyncConnection = create<{ connected: boolean }>(() => ({ connected: false }));
