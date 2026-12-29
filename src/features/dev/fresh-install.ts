import { clearMissionState } from '@/features/account/phone-switch';
import { deleteAllSnapshots } from '@/features/missions/snapshot-files';
import { forgetTokens } from '@/lib/api/client';
import { stopSyncUntilReload } from '@/features/sync/sync-controller';
import { DEFAULT_DB_FILE, deleteDatabaseFile, getAppDatabase, getOpenDatabaseFile, switchAppDatabase } from '@/lib/db/app-database';
import { createPowerSyncAppDb } from '@/lib/db/powersync-db';
import { isFileSynced } from '@/lib/db/synced-files';
import { DEFAULT_ACCOUNT, useAccount } from '@/stores/account';
import { INITIAL_LAYERS_VIEW, useLayersView } from '@/stores/layers-view';
import { DEFAULT_MY_LOCATION, useMyLocation } from '@/stores/my-location';
import { DEFAULT_PHONE_ACCOUNTS, usePhoneAccounts } from '@/stores/phone-accounts';
import { DEFAULT_PROFILE, useProfile } from '@/stores/profile';
import { DEFAULT_SETTINGS, useSettings } from '@/stores/settings';
import { DEFAULT_TERMS, useTerms } from '@/stores/terms';

import { clearMissionData } from './commands';
import { firstRunStores, type FirstRun } from './first-run';

/**
 * Development only: the phone as if the app were just installed. Stops sync first, for good until the reload. The file
 * of an account that syncs is deleted, as an uninstall would (deleting its rows through the synced tables would queue
 * deletes for the server, and every phone of that account would lose its missions); every other account's file is
 * emptied, each in its own write. Deletes every thumbnail, forgets the session's tokens on the phone (the server isn't
 * told) and puts every persisted store back to its defaults. rtap.db is left open, as a new install opens it. The
 * caller reloads the JS next, so the app starts again on the welcome screen. A file that won't open, clear or delete is
 * skipped and named in `failed`. With `firstRun` (test runs: the reset link's `ready`), the Terms and profile stores are
 * put straight to after the first run instead of their defaults (`./first-run`).
 */
export async function freshInstall(firstRun?: FirstRun): Promise<{ failed: string[] }> {
  const failed: string[] = [];
  const clear = async (file: string, run: () => Promise<void>) => {
    try {
      await run();
    } catch (error) {
      console.error(`[dev] fresh install: could not clear ${file}`, error);
      failed.push(file);
    }
  };

  // Nothing uploads from here on: not the deletes, nor one account's queue with another's pass.
  await stopSyncUntilReload().catch((error: unknown) => console.error('[dev] fresh install: could not stop sync', error));

  // The open file first, then rtap.db made the open one, so no file is ever opened twice at once. Deleting the open
  // file opens rtap.db in its place.
  const wasOpen = getOpenDatabaseFile();
  await clear(wasOpen, () => (isFileSynced(wasOpen) ? deleteDatabaseFile(wasOpen) : clearMissionData(getAppDatabase())));
  if (wasOpen !== DEFAULT_DB_FILE) {
    await clear(DEFAULT_DB_FILE, async () => {
      if (isFileSynced(DEFAULT_DB_FILE)) return deleteDatabaseFile(DEFAULT_DB_FILE);
      await switchAppDatabase(DEFAULT_DB_FILE);
      await clearMissionData(getAppDatabase());
    });
  }
  // rtap.db deleted while another file was open: a new, empty one opens.
  if (getOpenDatabaseFile() !== DEFAULT_DB_FILE) await clear(DEFAULT_DB_FILE, () => switchAppDatabase(DEFAULT_DB_FILE));
  clearMissionState();
  const others = new Set(usePhoneAccounts.getState().accounts.map((a) => a.file));
  others.delete(wasOpen);
  others.delete(DEFAULT_DB_FILE);
  for (const file of others) {
    await clear(file, async () => {
      if (isFileSynced(file)) return deleteDatabaseFile(file);
      const { db, close } = createPowerSyncAppDb(file, { synced: false });
      try {
        await clearMissionData(db);
      } finally {
        await close();
      }
    });
  }
  deleteAllSnapshots();

  await forgetTokens().catch(() => {});
  // The list before the profile: the open entry follows the phone's callsign, and there is none open by then.
  const after = firstRun ? firstRunStores(firstRun) : null;
  usePhoneAccounts.setState(DEFAULT_PHONE_ACCOUNTS);
  useAccount.setState(after ? { ...DEFAULT_ACCOUNT, ...after.account } : DEFAULT_ACCOUNT);
  useProfile.setState(after?.profile ?? DEFAULT_PROFILE);
  useSettings.setState(DEFAULT_SETTINGS);
  useMyLocation.setState(DEFAULT_MY_LOCATION);
  useLayersView.setState(INITIAL_LAYERS_VIEW);
  // Nothing agreed: the first-launch Terms gate shows again (with a first run: agreed).
  useTerms.setState(after?.terms ?? DEFAULT_TERMS);
  return { failed };
}
