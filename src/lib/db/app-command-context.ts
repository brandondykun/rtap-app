import { useSyncExternalStore } from 'react';

import { getDeviceId } from '@/lib/identity/device-id';

import { getAppDatabase, onAppDatabaseChange } from './app-database';
import type { CommandContext } from './command-context';

let instance: CommandContext | null = null;

/** The app's command context: open on-device database, device identity, wall clock. A new one after each switch. */
export function getAppCommandContext(): CommandContext {
  const db = getAppDatabase();
  if (instance?.db !== db) instance = { db, actorId: getDeviceId, now: Date.now };
  return instance;
}

/** The app's command context, re-rendering with the new one when the database switches. */
export function useAppCommandContext(): CommandContext {
  return useSyncExternalStore(onAppDatabaseChange, getAppCommandContext);
}
