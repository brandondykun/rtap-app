import { useRememberedObservable } from '@/hooks/use-observable';
import { useCommandContext } from '@/lib/db/command-context-provider';
import { useAccount } from '@/stores/account';
import { useMissionRunning } from '@/stores/mission-sharing';

import { isViewOnly, observeMissionAccess, type MissionAccess, type MissionRole } from './roles';

export type MissionAccessState = { role: MissionRole; viewOnly: boolean; canInvite: boolean };

const LOCAL: MissionAccess = { role: 'local', canInvite: false, members: [] };

/**
 * The user's place in a mission and what it lets them do: `viewOnly` while they're a member (not its host) and it isn't
 * running, so every edit entry point is off; `canInvite` as in `observeMissionAccess`. Live: follows sync and what the
 * server last said about the mission. Until the members are read it's `local` (editable).
 */
export function useMissionAccess(missionId: string): MissionAccessState {
  const ctx = useCommandContext();
  const myPublicId = useAccount((s) => s.user?.public_id ?? null);
  const access = useRememberedObservable(ctx.db, `mission-access:${missionId}:${myPublicId ?? ''}`, () => observeMissionAccess(ctx.db, missionId, myPublicId), LOCAL, [
    ctx,
    missionId,
    myPublicId,
  ]);
  const running = useMissionRunning(missionId);
  return { role: access.role, viewOnly: isViewOnly(access.role, running), canInvite: access.canInvite };
}
