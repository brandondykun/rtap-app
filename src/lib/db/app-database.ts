import type { AppDb } from './app-db';
import { createPowerSyncAppDb } from './powersync-db';

/** The file every install already has; the first account on the phone keeps it (see `stores/phone-accounts.ts`). */
export const DEFAULT_DB_FILE = 'rtap.db';

type Open = { file: string; db: AppDb; close: () => Promise<void> };

let initialFile = DEFAULT_DB_FILE;
let open: Open | null = null;
const listeners = new Set<() => void>();
// Switches run one after the other: each waits for the one before it, whether it worked or not.
let queue: Promise<void> = Promise.resolve();

/** Which file `getAppDatabase()` opens first. Set before the first use; ignored once a file is open. */
export function setInitialDatabaseFile(file: string): void {
  if (!open) initialFile = file;
}

function ensureOpen(): Open {
  if (!open) {
    open = { file: initialFile, ...createPowerSyncAppDb(initialFile) };
    // Queries wait for PowerSync's initialisation, so this first one rejects if setting up the database failed.
    open.db.getOptional('SELECT 1').catch((error: unknown) => console.error('[db] setup failed', error));
  }
  return open;
}

/** The open on-device database (PowerSync, local-only tables). Opens the initial file on the first call. */
export function getAppDatabase(): AppDb {
  return ensureOpen().db;
}

/** The file that is open, or that the first `getAppDatabase()` will open. */
export function getOpenDatabaseFile(): string {
  return open?.file ?? initialFile;
}

/** Called after a switch, once the new file is open. Returns the unsubscribe. */
export function onAppDatabaseChange(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

async function switchNow(file: string): Promise<void> {
  const old = ensureOpen();
  if (old.file === file) return;
  const next = createPowerSyncAppDb(file);
  try {
    // Waits for PowerSync's setup: a rejection means the file can't be opened, and the old one stays.
    await next.db.getOptional('SELECT 1');
  } catch (error) {
    await next.close().catch((closeError: unknown) => console.error('[db] close failed', closeError));
    throw error;
  }
  open = { file, ...next };
  // One listener failing can't undo a swap that has happened, or keep the others from hearing of it.
  listeners.forEach((listener) => {
    try {
      listener();
    } catch (error) {
      console.error('[db] change listener failed', error);
    }
  });
  closeLater(old);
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
  const run = queue.then(() => switchNow(file));
  queue = run.catch(() => {});
  return run;
}
