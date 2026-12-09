import { useEffect } from 'react';

import { useMissionRun } from '@/features/sharing/mission-run';
import type { MissionRole } from '@/features/sharing/roles';
import { useMissionAccess } from '@/features/sharing/use-mission-access';
import { useLocationSharing } from '@/stores/location-sharing';
import { useToast } from '@/stores/toast';

import { OWNER_STOP_DETAIL, OWNER_STOP_NOTICE } from './messages';

/** Only a mission's owner and members share their location in it, so only they have a switch an owner's stop turns off. */
export const sharesIn = (role: MissionRole): role is 'owner' | 'member' => role === 'owner' || role === 'member';

/**
 * The owner stopped everyone's location sharing in a mission at `stoppedAt` (the server's time, as received: from sync,
 * a socket `location_stopped` or a 409 `location_stopped`): turns this device's switch there off unless it already
 * acknowledged that stop, and remembers it so turning on again acknowledges it. A member sees the notice once, when
 * it turned the switch off; the owner, who did it, doesn't.
 */
export function noteOwnerStop(missionId: string, stoppedAt: string, missionCreatedAtMs: number, role: 'owner' | 'member'): void {
  const turnedOff = useLocationSharing.getState().noteStop(missionId, stoppedAt, missionCreatedAtMs);
  if (turnedOff && role === 'member') useToast.getState().show(OWNER_STOP_NOTICE, 'info', { detail: OWNER_STOP_DETAIL });
}

/**
 * Follows the mission's synced owner's stop (`location_stopped_at`): a stop that arrived while the app was closed or
 * offline turns the switch off, with the notice, when this mounts; one arriving while it's mounted, at once. Each stop
 * only once (`noteStop` is idempotent). Waits until the user's role in the mission is read.
 */
export function useOwnerStop(missionId: string): void {
  const { role } = useMissionAccess(missionId);
  const run = useMissionRun(missionId)?.run ?? null;
  const stoppedAtMs = run?.locationStoppedAt ?? null;
  const createdAt = run?.createdAt ?? null;
  useEffect(() => {
    if (stoppedAtMs === null || createdAt === null || !sharesIn(role)) return;
    // The server stamps stops in whole milliseconds, so this is the same time it compares `ackStop` with.
    noteOwnerStop(missionId, new Date(stoppedAtMs).toISOString(), createdAt, role);
  }, [missionId, stoppedAtMs, createdAt, role]);
}
