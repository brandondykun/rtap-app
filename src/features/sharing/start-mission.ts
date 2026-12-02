import { filter, firstValueFrom, map, timeout } from 'rxjs';

import { refreshMe } from '@/features/account/refresh-me';
import { activeSubscription } from '@/features/account/subscription';
import { toastProblems } from '@/features/sync/problem-toast';
import { syncLimits } from '@/features/sync/sync-controller';
import type { components } from '@/lib/api/schema';
import type { CommandContext } from '@/lib/db/command-context';
import { isMissionPersonal } from '@/lib/db/shared-views';
import { Tables } from '@/lib/db/schema';
import { SYNCED_TABLE_NAMES } from '@/lib/db/sync-config';
import { shareMission } from '@/lib/sync/first-copy';
import { checkRows } from '@/lib/sync/limits';
import { replaceMissionProblems } from '@/lib/sync/problems';
import { useAccount } from '@/stores/account';

import { renewIdsIn } from './copy-mission';
import { endMissionOnServer, startMissionOnServer, type MissionSharing, type SharingError, type SharingResult } from './api';

type User = components['schemas']['User'];

/** How long Start waits for a newly shared mission to reach the server before saying it's still uploading. */
export const UPLOAD_WAIT_MS = 30_000;

/** What Start does besides the server: replaced in tests. */
export type StartDeps = {
  start(missionId: string, opPass: string | null): Promise<SharingResult<MissionSharing>>;
  refreshMe(): Promise<void>;
  user(): User | null;
  now(): number;
  uploadWaitMs: number;
};

const appDeps: StartDeps = {
  start: startMissionOnServer,
  refreshMe,
  user: () => useAccount.getState().user,
  now: Date.now,
  uploadWaitMs: UPLOAD_WAIT_MS,
};

/**
 * Whether the account (as `/me` last said) has something to start this mission with: a subscription, an Op Pass not
 * used yet, or the one already used on this mission while it lasts. The server decides; this only spares sharing a
 * mission that can't start.
 */
export function canStart(user: User | null, missionId: string, now: number): boolean {
  if (!user) return false;
  if (activeSubscription(user, now)) return true;
  return user.op_passes.some(
    (p) => (p.mission === null && p.expires_at === null) || (p.mission === missionId && p.expires_at !== null && Date.parse(p.expires_at) > now),
  );
}

/**
 * How many missions the account hosts on the server, running or stopped, as sync last brought them: the server keeps at
 * most `max_hosted_missions` (on `/me`), so sharing one more needs one deleted first. One taken off the server (its
 * own member row departing, or hidden after its departure) still syncs for its copy window, but no longer counts.
 */
export async function hostedMissionCount(ctx: CommandContext, publicId: string): Promise<number> {
  const row = await ctx.db.getOptional<{ n: number }>(
    `SELECT COUNT(*) AS n FROM ${SYNCED_TABLE_NAMES.missions} m
     WHERE m.owner_public_id = ?
       AND NOT EXISTS (SELECT 1 FROM ${Tables.missionMembers} me WHERE me.mission_id = m.id AND me.public_id = ? AND me.state != 'active')
       AND m.id NOT IN (SELECT mission_id FROM ${Tables.departedMissions})`,
    [publicId, publicId],
  );
  return row?.n ?? 0;
}

const refused = (code: string, message = ''): { ok: false; error: SharingError } => ({ ok: false, error: { code, message } });

/** Resolves true once nothing of the mission's own row waits to upload, false if it still does after `ms`. */
function uploaded(ctx: CommandContext, missionId: string, ms: number): Promise<boolean> {
  return firstValueFrom(
    ctx.db
      .watch<{ n: number }>(
        "SELECT COUNT(*) AS n FROM ps_crud WHERE json_extract(data, '$.id') = ? OR json_extract(data, '$.data.mission_id') = ?",
        [missionId, missionId],
        ['ps_crud'],
      )
      .pipe(
        map((rows) => (rows[0]?.n ?? 0) === 0),
        filter(Boolean),
        timeout({ first: ms, with: () => [false] }),
      ),
  );
}

/** What the personal half of Start (and Sync to cloud) needs besides the database: replaced in tests. */
export type UploadDeps = Pick<StartDeps, 'user' | 'now' | 'uploadWaitMs'>;

/**
 * The personal half of Start, and all of Sync to cloud: a personal mission is checked (as many missions in the cloud
 * as the server keeps: `mission_limit`; a row the server would refuse is recorded and shown, and nothing is shared
 * until it's fixed: `needs_fixing`), then shared (copied to the synced tables), then waited on until it has uploaded
 * (`not_uploaded` when it still hasn't, e.g. offline: it stays shared and uploads once online). Already shared, it's
 * only waited on. Never asks the server to start it.
 *
 * `freshIds`: shared under new ids (`renewIdsIn`), once it has passed the checks. Resolves with the mission's id as
 * shared (new with `freshIds`); `not_uploaded` then carries it as `data.missionId`.
 */
export async function uploadPersonal(
  ctx: CommandContext,
  missionId: string,
  deps: UploadDeps,
  { freshIds = false }: { freshIds?: boolean } = {},
): Promise<SharingResult<string>> {
  let id = missionId;
  if (ctx.synced && (await isMissionPersonal(ctx.db, missionId))) {
    const user = deps.user();
    if (user && (await hostedMissionCount(ctx, user.public_id)) >= user.max_hosted_missions) {
      return { ok: false, error: { code: 'mission_limit', message: '', data: { limit: user.max_hosted_missions } } };
    }
    const limits = syncLimits();
    if (limits) {
      const now = deps.now();
      const problems = (await checkRows(ctx.db, limits, missionId)).map((p) => ({ ...p, detail: null, createdAt: now }));
      await replaceMissionProblems(ctx.db, missionId, problems);
      if (problems.length > 0) {
        await toastProblems(ctx.db, problems, limits);
        return refused('needs_fixing');
      }
    }
    if (freshIds) id = await ctx.db.writeTransaction((tx) => renewIdsIn(tx, missionId));
    await shareMission(ctx.db, id);
  }
  if (!(await uploaded(ctx, id, deps.uploadWaitMs))) {
    return id === missionId ? refused('not_uploaded') : { ok: false, error: { code: 'not_uploaded', message: '', data: { missionId: id } } };
  }
  return { ok: true, value: id };
}

/**
 * Start: shares the mission with its team and asks the server to start it. A personal mission is shared first
 * (`uploadPersonal`); already shared (or restarting), it's just started.
 *
 * `opPass`: the unused Op Pass the host picked to start with (Start with…); none, only the subscription (or a pass
 * already on the mission) counts: the server never uses a pass on its own (`op_pass_needed`).
 *
 * Fails with the server's code (`no_entitlement`, `other_mission_running`, `over_seat_cap`, ...), or `no_entitlement`
 * before anything is shared when `/me` (asked again) shows nothing to start with, or `uploadPersonal`'s
 * (`needs_fixing`, `mission_limit`, `not_uploaded`).
 */
export async function startMission(
  ctx: CommandContext,
  missionId: string,
  deps: StartDeps = appDeps,
  opPass: string | null = null,
): Promise<SharingResult<MissionSharing>> {
  if (!canStart(deps.user(), missionId, deps.now())) {
    // A purchase or grant this device hasn't heard of yet.
    await deps.refreshMe().catch(() => {});
    if (!canStart(deps.user(), missionId, deps.now())) return refused('no_entitlement');
  }
  const uploadedHere = await uploadPersonal(ctx, missionId, deps);
  if (!uploadedHere.ok) return uploadedHere;
  const started = await deps.start(missionId, opPass);
  // A pass may have been used (Account and Plans catch up), or the server says one must be picked: a pass this device
  // hadn't heard of, so the next Start offers it.
  if (started.ok || started.error.code === 'op_pass_needed') void deps.refreshMe().catch(() => {});
  return started;
}

/** End: stops sharing the mission. Everything stays, and Start picks up where it left off. */
export const endMission = (missionId: string): Promise<SharingResult<MissionSharing>> => endMissionOnServer(missionId);
