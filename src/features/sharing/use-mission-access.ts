import { useRememberedObservable } from '@/hooks/use-observable';
import { useCommandContext } from '@/lib/db/command-context-provider';
import { useAccount } from '@/stores/account';

import { useMissionRunning } from './mission-run';
import { isViewOnly, observeMissionAccess, type MissionAccess, type MissionRole } from './roles';

/** `known`: the members and whether it runs have been read; until then it's `local` and editable, never a guess at a lock. */
export type MissionAccessState = { role: MissionRole; viewOnly: boolean; canInvite: boolean; known: boolean };

/**
 * The user's place in a mission and what it lets them do: `viewOnly` while they're a member (not its host) and it isn't
 * running, so every edit entry point is off; `canInvite` as in `observeMissionAccess`. Live: follows sync (the members,
 * and whether it runs, see `mission-run.ts`). Until the members are read it's `local` (editable).
 */
export function useMissionAccess(missionId: string): MissionAccessState {
  const ctx = useCommandContext();
  const myPublicId = useAccount((s) => s.user?.public_id ?? null);
  const access = useRememberedObservable<MissionAccess | null>(
    ctx.db,
    `mission-access:${missionId}:${myPublicId ?? ''}`,
    () => observeMissionAccess(ctx.db, missionId, myPublicId),
    null,
    [ctx, missionId, myPublicId],
  );
  const running = useMissionRunning(missionId);
  if (access === null || running === null) return { role: access?.role ?? 'local', viewOnly: false, canInvite: access?.canInvite ?? false, known: false };
  return { role: access.role, viewOnly: isViewOnly(access.role, running), canInvite: access.canInvite, known: true };
}
