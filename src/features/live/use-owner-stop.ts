import { useEffect } from 'react';
import { AppState } from 'react-native';

import { parseServerTime, useMissionRun } from '@/features/sharing/mission-run';
import type { MissionRole } from '@/features/sharing/roles';
import { useMissionAccess } from '@/features/sharing/use-mission-access';
import { useLocationSharing } from '@/stores/location-sharing';
import { useToast } from '@/stores/toast';

import { appInFront } from './app-in-front';
import { OWNER_STOP_DETAIL, OWNER_STOP_NOTICE } from './messages';

/** Only a mission's owner and members share their location in it, so only they have a switch an owner's stop turns off. */
export const sharesIn = (role: MissionRole): role is 'owner' | 'member' => role === 'owner' || role === 'member';

const showStopNotice = () => useToast.getState().show(OWNER_STOP_NOTICE, 'info', { detail: OWNER_STOP_DETAIL });

/**
 * The owner stopped everyone's location sharing in a mission at `stoppedAt` (the server's time, as received: from sync,
 * a socket `location_stopped` or a 409 `location_stopped`): turns this device's switch there off unless it already
 * acknowledged that stop, and remembers it so turning on again acknowledges it. A stop from before the user joined
 * (`joinedAtMs`, when known) was never theirs: acknowledged silently, the switch left as is. A member sees the notice
 * once, when it turned the switch off: at once with the app in front, else kept until it next is (a locked device
 * would let the toast time out unseen); the owner, who did it, doesn't.
 */
export function noteOwnerStop(
  missionId: string,
  stoppedAt: string,
  missionCreatedAtMs: number,
  role: 'owner' | 'member',
  joinedAtMs: number | null = null,
): void {
  const sharing = useLocationSharing.getState();
  const turnedOff = sharing.noteStop(missionId, stoppedAt, missionCreatedAtMs, joinedAtMs);
  if (!turnedOff || role !== 'member') return;
  if (appInFront()) showStopNotice();
  else sharing.addStopNotice(missionId);
}

/**
 * From the root layout: shows a stop notice kept while the app wasn't in front (`noteOwnerStop`), once, as soon as it
 * is: now, if it already is (a relaunch), or when it next comes to the front. One notice however many missions.
 */
export function startStopNoticeFollowsApp(): () => void {
  const flush = () => {
    if (useLocationSharing.getState().takeStopNotices().length > 0) showStopNotice();
  };
  if (appInFront()) flush();
  const subscription = AppState.addEventListener('change', (state) => {
    if (state === 'active') flush();
  });
  return () => subscription.remove();
}

/**
 * Follows the mission's synced owner's stop (`location_stopped_at`): a stop that arrived while the app was closed or
 * offline turns the switch off, with the notice, when this mounts; one arriving while it's mounted, at once. Each stop
 * only once (`noteStop` is idempotent). A stop from before the user joined the mission (their synced `joined_at`)
 * leaves the switch on and is acknowledged. Waits until the user's role in the mission is read.
 */
export function useOwnerStop(missionId: string): void {
  const { role, joinedAt } = useMissionAccess(missionId);
  const run = useMissionRun(missionId)?.run ?? null;
  const stoppedAtMs = run?.locationStoppedAt ?? null;
  const createdAt = run?.createdAt ?? null;
  const joinedAtMs = parseServerTime(joinedAt);
  useEffect(() => {
    if (stoppedAtMs === null || createdAt === null || !sharesIn(role)) return;
    // The server stamps stops in whole milliseconds, so this is the same time it compares `ackStop` with.
    noteOwnerStop(missionId, new Date(stoppedAtMs).toISOString(), createdAt, role, joinedAtMs);
  }, [missionId, stoppedAtMs, createdAt, role, joinedAtMs]);
}
