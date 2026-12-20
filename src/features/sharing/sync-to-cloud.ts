import { refreshMe } from '@/features/account/refresh-me';
import { activeSubscription } from '@/features/account/subscription';
import type { CommandContext } from '@/lib/db/command-context';
import { useAccount } from '@/stores/account';

import type { SharingResult } from './api';
import { uploadPersonal, UPLOAD_WAIT_MS, type StartDeps } from './start-mission';

/** What Sync to cloud does besides the database: replaced in tests. */
export type SyncDeps = Pick<StartDeps, 'refreshMe' | 'user' | 'now' | 'uploadWaitMs'>;

const appDeps: SyncDeps = {
  refreshMe,
  user: () => useAccount.getState().user,
  now: Date.now,
  uploadWaitMs: UPLOAD_WAIT_MS,
};

const refused = (code: string): SharingResult<null> => ({ ok: false, error: { code, message: '' } });

/**
 * Sync to cloud: a personal mission (only on this device) goes to the server to sync across the account's devices,
 * never started (the server marks it `sync_only`). It needs a subscription: an Op Pass doesn't cover it
 * (`no_subscription`, after asking `/me` again for one this device hasn't heard of). Then it's the personal half of
 * Start (`uploadPersonal`: `mission_limit`, `needs_fixing`, `not_uploaded`). A file that doesn't sync (the email not
 * confirmed yet) can't: `email_not_confirmed`.
 */
export async function syncToCloud(ctx: CommandContext, missionId: string, deps: SyncDeps = appDeps): Promise<SharingResult<null>> {
  if (!activeSubscription(deps.user(), deps.now())) {
    await deps.refreshMe().catch(() => {});
    if (!activeSubscription(deps.user(), deps.now())) return refused('no_subscription');
  }
  if (!ctx.synced) return refused('email_not_confirmed');
  return uploadPersonal(ctx, missionId, deps);
}

/**
 * The copy a leave kept, synced when the account has a subscription, so it is on every device of the account (they make
 * no copy of their own, see `departures.ts`); without one (an Op Pass doesn't count, and `/me` isn't asked again) it
 * stays on this device only, as it does when the server keeps no more missions or a row needs fixing. True once it is
 * shared: uploaded, or queued to upload once online.
 */
export async function syncLeaveCopy(ctx: CommandContext, copyId: string, deps: SyncDeps = appDeps): Promise<boolean> {
  if (!ctx.synced || !activeSubscription(deps.user(), deps.now())) return false;
  const r = await uploadPersonal(ctx, copyId, deps);
  return r.ok || r.error.code === 'not_uploaded';
}
