import type { AbstractPowerSyncDatabase } from '@powersync/common';

import type { AppDb } from './app-db';
import { createPowerSyncAppDb, deletePowerSyncDbFile, type PowerSyncAppDb } from './powersync-db';
import { makeSchema } from './schema';
import { createSharedViews } from './shared-views';
import { forgetFileSynced, isFileSynced, markFileSynced } from './synced-files';

/** The file every install already has; the first account on the phone keeps it (see `stores/phone-accounts.ts`). */
export const DEFAULT_DB_FILE = 'rtap.db';

/** The open file; `synced` once it reads the synced tables. */
type Open = PowerSyncAppDb & { file: string; synced: boolean };

let initialFile = DEFAULT_DB_FILE;
let open: Open | null = null;
const listeners = new Set<() => void>();
let beforeSwitch: (() => Promise<void>) | null = null;
/** Files switched away from, until they have closed. */
const closing = new Map<string, Promise<void>>();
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
 * on, its rows so far stay under `local_<name>`, and it opens synced from now on. `copy` (the first copy of
 * its rows) runs before anyone is told, so open screens re-read once the rows are back; a copy that fails is logged
 * (the next sync run resumes it). Until the copy has written a mission, an edit to it reaches the empty synced tables
 * and changes nothing: the window is the switch plus one mission's copy for the open mission (copied first), longer for
 * the others, which aren't on screen. Runs in the file-switch queue; if by its turn another file is open (the user
 * switched accounts meanwhile), it changes nothing and rejects. Also rejects, changing nothing, when the schema can't
 * be changed. Does nothing for a file that already syncs.
 */
export function switchOpenFileToSynced(file: string, copy?: (db: AppDb) => Promise<void>): Promise<void> {
  return enqueue(async () => {
    const current = ensureOpen();
    if (current.file !== file) throw new Error(`Can't switch ${file} to synced: ${current.file} is open`);
    if (isFileSynced(file)) return;
    // updateSchema doesn't wait for the database to finish opening, as queries do.
    await current.powerSync.waitForReady();
    // Uses wait while the plain names are missing (between the schema change and the views), and watches that met the
    // gap start again after it.
    await current.gate.hold(async () => {
      await current.powerSync.updateSchema(makeSchema(true));
      await createSharedViews((sql) => current.powerSync.execute(sql));
    });
    markFileSynced(file);
    current.synced = true;
    try {
      await copy?.(current.db);
    } catch (error) {
      console.error('[db] copy after the switch failed', error);
    }
    // Watches don't re-run on a schema change: open screens subscribe again to read the synced tables.
    notifyListeners();
  });
}

/**
 * Development only (Fresh install): deletes `file` from the phone, as an uninstall would, and forgets that it syncs.
 * Its rows are never deleted one by one (through a synced file's views that would queue deletes for the server). An
 * open file is closed first and rtap.db (a new, empty one if it was rtap.db) opens in its place; listeners hear of it.
 * A file switched away from is deleted once it has closed. Rejects, keeping the file's mark, when the file is still
 * there afterwards. Runs in the file-switch queue.
 */
export function deleteDatabaseFile(file: string): Promise<void> {
  return enqueue(async () => {
    const wasOpen = open?.file === file ? open : null;
    try {
      if (wasOpen) {
        open = null;
        initialFile = DEFAULT_DB_FILE;
        await wasOpen.close();
      } else {
        await closing.get(file);
      }
      // Its mark stays unless it's really gone: a synced file opened as a local one would show none of its rows.
      if (!deletePowerSyncDbFile(file)) throw new Error(`Couldn't delete ${file}: it is still there`);
      forgetFileSynced(file);
    } finally {
      if (wasOpen) {
        ensureOpen();
        notifyListeners();
      }
    }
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
  const closed = new Promise<void>((resolve) => {
    setTimeout(() => {
      old
        .close()
        .catch((error: unknown) => console.error('[db] close failed', error))
        .finally(() => {
          if (closing.get(old.file) === closed) closing.delete(old.file);
          resolve();
        });
    }, 0);
  });
  closing.set(old.file, closed);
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
