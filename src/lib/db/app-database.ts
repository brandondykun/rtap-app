import type { AbstractPowerSyncDatabase } from '@powersync/common';

import type { AppDb } from './app-db';
import { createPowerSyncAppDb, type PowerSyncAppDb } from './powersync-db';
import { makeSchema } from './schema';
import { isFileSynced, markFileSynced } from './synced-files';

/** The file every install already has; the first account on the phone keeps it (see `stores/phone-accounts.ts`). */
export const DEFAULT_DB_FILE = 'rtap.db';

/** The open file; `synced` once it reads the synced tables. */
type Open = PowerSyncAppDb & { file: string; synced: boolean };

let initialFile = DEFAULT_DB_FILE;
let open: Open | null = null;
const listeners = new Set<() => void>();
let beforeSwitch: (() => Promise<void>) | null = null;
// Switches run one after the other: each waits for the one before it, whether it worked or not.
let queue: Promise<void> = Promise.resolve();

/** Which file `getAppDatabase()` opens first. Set before the first use; ignored once a file is open. */
export function setInitialDatabaseFile(file: string): void {
  if (!open) initialFile = file;
}

/** Opens `file` with the synced schema when it syncs, else the local one. */
function openFile(file: string): Open {
  const synced = isFileSynced(file);
  return { file, synced, ...createPowerSyncAppDb(file, { synced }) };
}

/**
 * Registers what must finish before another file opens: the sync controller's disconnect, so one account's upload queue
 * is never sent with another account's pass. src/lib can't import it. A switch it rejects doesn't happen.
 */
export function onBeforeFileSwitch(handler: (() => Promise<void>) | null): void {
  beforeSwitch = handler;
}

function ensureOpen(): Open {
  if (!open) {
    open = openFile(initialFile);
    // Queries wait for PowerSync's initialisation, so this first one rejects if setting up the database failed.
    open.db.getOptional('SELECT 1').catch((error: unknown) => console.error('[db] setup failed', error));
  }
  return open;
}

/** The open on-device database (PowerSync). Opens the initial file on the first call. */
export function getAppDatabase(): AppDb {
  return ensureOpen().db;
}

/** The PowerSync instance of the open file, for connecting it to sync. Opens the initial file on the first call. */
export function getOpenPowerSync(): AbstractPowerSyncDatabase {
  return ensureOpen().powerSync;
}

/**
 * Switches `file`, which must be the open file, to the synced tables: its plain names reach the synced tables from now
 * on, its rows so far stay under `inactive_local_<name>` (copied across separately), and it opens synced from now on.
 * Runs in the file-switch queue; if by its turn another file is open (the user switched accounts meanwhile), it changes
 * nothing and rejects. Also rejects, changing nothing, when the schema can't be changed. Does nothing for a file that
 * already syncs.
 */
export function switchOpenFileToSynced(file: string): Promise<void> {
  return enqueue(async () => {
    const current = ensureOpen();
    if (current.file !== file) throw new Error(`Can't switch ${file} to synced: ${current.file} is open`);
    if (isFileSynced(file)) return;
    // updateSchema doesn't wait for the database to finish opening, as queries do.
    await current.powerSync.waitForReady();
    await current.powerSync.updateSchema(makeSchema(true));
    markFileSynced(file);
    current.synced = true;
    // Watches don't re-run on a schema change: open screens subscribe again to read the synced tables.
    notifyListeners();
  });
}

/** Whether the open file reads the synced tables. Opens the initial file on the first call. */
export function isOpenFileSynced(): boolean {
  return ensureOpen().synced;
}

/** The file that is open, or that the first `getAppDatabase()` will open. */
export function getOpenDatabaseFile(): string {
  return open?.file ?? initialFile;
}

/** Called after a switch, once the new file is open, and when the open file switches to synced. Returns the unsubscribe. */
export function onAppDatabaseChange(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

async function switchNow(file: string): Promise<void> {
  const old = ensureOpen();
  if (old.file === file) return;
  if (beforeSwitch) await beforeSwitch();
  const next = openFile(file);
  try {
    // Waits for PowerSync's setup: a rejection means the file can't be opened, and the old one stays.
    await next.db.getOptional('SELECT 1');
  } catch (error) {
    await next.close().catch((closeError: unknown) => console.error('[db] close failed', closeError));
    throw error;
  }
  open = next;
  notifyListeners();
  closeLater(old);
}

function notifyListeners(): void {
  // One listener failing can't undo a swap that has happened, or keep the others from hearing of it.
  listeners.forEach((listener) => {
    try {
      listener();
    } catch (error) {
      console.error('[db] change listener failed', error);
    }
  });
}

/**
 * Closes a file the app has switched away from, a macrotask later: React re-renders onto the new file first, so the
 * cleanups of screens still holding the old one (a mission map's camera save and snapshot) run while it is open.
 * Writes that still reach it after that fail on their own and are caught where they're made.
 */
function closeLater(old: Open): void {
  setTimeout(() => {
    old.close().catch((error: unknown) => console.error('[db] close failed', error));
  }, 0);
}

/**
 * Opens `file` and makes it the app's database: the new file must answer a first query before the swap, listeners
 * hear of it, and the old file closes a moment later (resolving doesn't wait for that). Does nothing when `file` is
 * already open; rejects, keeping the old file, when it can't be opened. A call made while another runs waits for it.
 */
export function switchAppDatabase(file: string): Promise<void> {
  return enqueue(() => switchNow(file));
}

function enqueue(task: () => Promise<void>): Promise<void> {
  const run = queue.then(task);
  queue = run.catch(() => {});
  return run;
}
