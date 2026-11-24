import { clearMissionState } from '@/features/account/phone-switch';
import { deleteAllSnapshots } from '@/features/missions/snapshot-files';
import { forgetTokens } from '@/lib/api/client';
import { DEFAULT_DB_FILE, getAppDatabase, getOpenDatabaseFile, switchAppDatabase } from '@/lib/db/app-database';
import { createPowerSyncAppDb } from '@/lib/db/powersync-db';
import { isFileSynced } from '@/lib/db/synced-files';
import { DEFAULT_ACCOUNT, useAccount } from '@/stores/account';
import { INITIAL_LAYERS_VIEW, useLayersView } from '@/stores/layers-view';
import { DEFAULT_MY_LOCATION, useMyLocation } from '@/stores/my-location';
import { DEFAULT_PHONE_ACCOUNTS, usePhoneAccounts } from '@/stores/phone-accounts';
import { DEFAULT_PROFILE, useProfile } from '@/stores/profile';
import { DEFAULT_SETTINGS, useSettings } from '@/stores/settings';

import { clearMissionData } from './commands';

/**
 * Development only: the phone as if the app were just installed. Empties the missions file of every account on the
 * phone (each in its own write), deletes every thumbnail, forgets the session's tokens on the phone (the server isn't
 * told) and puts every persisted store back to its defaults. rtap.db is left open, as a new install opens it. The caller
 * reloads the JS next, so the app starts again on the welcome screen. A file that won't open or clear is skipped and
 * named in `failed`.
 */
export async function freshInstall(): Promise<{ failed: string[] }> {
  const failed: string[] = [];
  const clear = async (file: string, run: () => Promise<void>) => {
    try {
      await run();
    } catch (error) {
      console.error(`[dev] fresh install: could not clear ${file}`, error);
      failed.push(file);
    }
  };

  // The open file first, then rtap.db made the open one, so no file is ever opened twice at once.
  const wasOpen = getOpenDatabaseFile();
  await clear(wasOpen, () => clearMissionData(getAppDatabase()));
  if (wasOpen !== DEFAULT_DB_FILE) {
    await clear(DEFAULT_DB_FILE, async () => {
      await switchAppDatabase(DEFAULT_DB_FILE);
      await clearMissionData(getAppDatabase());
    });
  }
  clearMissionState();
  const others = new Set(usePhoneAccounts.getState().accounts.map((a) => a.file));
  others.delete(wasOpen);
  others.delete(DEFAULT_DB_FILE);
  for (const file of others) {
    await clear(file, async () => {
      const { db, close } = createPowerSyncAppDb(file, { synced: isFileSynced(file) });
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
  usePhoneAccounts.setState(DEFAULT_PHONE_ACCOUNTS);
  useAccount.setState(DEFAULT_ACCOUNT);
  useProfile.setState(DEFAULT_PROFILE);
  useSettings.setState(DEFAULT_SETTINGS);
  useMyLocation.setState(DEFAULT_MY_LOCATION);
  useLayersView.setState(INITIAL_LAYERS_VIEW);
  return { failed };
}
