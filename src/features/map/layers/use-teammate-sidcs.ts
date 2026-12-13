import { useMemo } from 'react';

import { teammateSidc } from '@/features/symbology/presets';

import { useTeammateAccess } from './use-teammate-access';

/** The distinct role symbols of the mission's other active members, so their map images are ready before they're drawn. */
export function useTeammateSidcs(missionId: string): string[] {
  const { access, myPublicId } = useTeammateAccess(missionId);
  return useMemo(
    () => [...new Set(access.members.filter((m) => m.publicId !== myPublicId).map((m) => teammateSidc(m.missionRole, m.missionLeader)))],
    [access.members, myPublicId],
  );
}
