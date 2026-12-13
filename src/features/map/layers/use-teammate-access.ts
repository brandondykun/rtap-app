import { observeMissionAccess, type MissionAccess } from '@/features/sharing/roles';
import { useRememberedObservable } from '@/hooks/use-observable';
import { useCommandContext } from '@/lib/db/command-context-provider';
import { useAccount } from '@/stores/account';

const NO_ACCESS: MissionAccess = { role: 'local', canInvite: false, members: [], joinedAt: null };

/** The mission's members as the map reads them: one remembered read, shared by the teammates layer and its symbol images. */
export function useTeammateAccess(missionId: string): { access: MissionAccess; myPublicId: string | null } {
  const ctx = useCommandContext();
  const myPublicId = useAccount((s) => s.user?.public_id ?? null);
  const access = useRememberedObservable(ctx.db, `mission-access:${missionId}:${myPublicId ?? ''}`, () => observeMissionAccess(ctx.db, missionId, myPublicId), NO_ACCESS, [
    ctx,
    missionId,
    myPublicId,
  ]);
  return { access, myPublicId };
}
