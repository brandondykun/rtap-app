import { useSyncExternalStore } from 'react';

import { getDeviceId } from '@/lib/identity/device-id';

import { getAppDatabase, getOpenDatabaseFile, isOpenFileSynced, onAppDatabaseChange } from './app-database';
import type { CommandContext } from './command-context';

let instance: CommandContext | null = null;
let instanceSynced = false;
let syncedFileActor: ((file: string) => string | null) | null = null;

/**
 * Registers who a synced file's records are stamped with: the public id of the account that owns `file`, null when
 * unknown (the device id is used then). The sync feature registers it; src/lib can't import the accounts store.
 */
export function onSyncedFileActor(provider: ((file: string) => string | null) | null): void {
  syncedFileActor = provider;
}

/**
 * The app's command context: open on-device database, who's acting, wall clock. A new one after each switch, and when
 * the open file starts syncing: then records are stamped with the account's public id instead of the device id.
 */
export function getAppCommandContext(): CommandContext {
  const db = getAppDatabase();
  const synced = isOpenFileSynced();
  if (instance?.db !== db || instanceSynced !== synced) {
    const file = getOpenDatabaseFile();
    const actorId = synced ? () => syncedFileActor?.(file) ?? getDeviceId() : getDeviceId;
    instance = { db, actorId, now: Date.now, synced };
    instanceSynced = synced;
  }
  return instance;
}

/** The app's command context, re-rendering with the new one when the database switches or starts syncing. */
export function useAppCommandContext(): CommandContext {
  return useSyncExternalStore(onAppDatabaseChange, getAppCommandContext);
}
