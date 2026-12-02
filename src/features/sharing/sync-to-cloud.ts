import { refreshMe } from '@/features/account/refresh-me';
import { activeSubscription } from '@/features/account/subscription';
import type { CommandContext } from '@/lib/db/command-context';
import { useAccount } from '@/stores/account';

import type { SharingResult } from './api';
import { isDepartureCopy } from './departures';
import { uploadPersonal, UPLOAD_WAIT_MS, type StartDeps } from './start-mission';

/** What Sync to cloud does besides the database: replaced in tests. */
export type SyncDeps = Pick<StartDeps, 'refreshMe' | 'user' | 'now' | 'uploadWaitMs'>;

const appDeps: SyncDeps = {
  refreshMe,
  user: () => useAccount.getState().user,
  now: Date.now,
  uploadWaitMs: UPLOAD_WAIT_MS,
};

const refused = (code: string): SharingResult<string> => ({ ok: false, error: { code, message: '' } });

/**
 * Sync to cloud: a personal mission (only on this device) goes to the server to sync across the account's devices,
 * never started (the server marks it `sync_only`). It needs a subscription: an Op Pass doesn't cover it
 * (`no_subscription`, after asking `/me` again for one this device hasn't heard of). Then it's the personal half of
 * Start (`uploadPersonal`: `mission_limit`, `needs_fixing`, `not_uploaded`). A file that doesn't sync (the email not
 * confirmed yet) can't: `email_not_confirmed`.
 *
 * A departure copy goes up under new ids (`isDepartureCopy`): each of the account's devices made its own copy with the
 * same ids, and the synced one must not hide theirs. Resolves with the mission's id as synced (new for such a copy;
 * `not_uploaded` then carries it as `data.missionId`).
 */
export async function syncToCloud(ctx: CommandContext, missionId: string, deps: SyncDeps = appDeps): Promise<SharingResult<string>> {
  if (!activeSubscription(deps.user(), deps.now())) {
    await deps.refreshMe().catch(() => {});
    if (!activeSubscription(deps.user(), deps.now())) return refused('no_subscription');
  }
  if (!ctx.synced) return refused('email_not_confirmed');
  const publicId = deps.user()?.public_id;
  const freshIds = publicId !== undefined && (await isDepartureCopy(ctx.db, missionId, publicId));
  return uploadPersonal(ctx, missionId, deps, { freshIds });
}
