import Storage from 'expo-sqlite/kv-store';

const KEY = 'synced-files';

/** The database files switched to the synced tables. Read fresh each time: a file is marked once, while it is open. */
function syncedFiles(): string[] {
  const stored = Storage.getItemSync(KEY);
  if (!stored) return [];
  try {
    const files: unknown = JSON.parse(stored);
    return Array.isArray(files) ? files.filter((file): file is string => typeof file === 'string') : [];
  } catch {
    return [];
  }
}

/** Whether `file` opens with the synced schema. */
export function isFileSynced(file: string): boolean {
  return syncedFiles().includes(file);
}

/** Records that `file` now syncs, so it opens with the synced schema from now on. A file never goes back (only Fresh install deletes it). */
export function markFileSynced(file: string): void {
  const files = syncedFiles();
  if (!files.includes(file)) Storage.setItemSync(KEY, JSON.stringify([...files, file]));
}

/** Development only (Fresh install): forgets that `file` syncs, once the file itself is deleted. */
export function forgetFileSynced(file: string): void {
  const files = syncedFiles();
  if (files.includes(file)) Storage.setItemSync(KEY, JSON.stringify(files.filter((f) => f !== file)));
}
