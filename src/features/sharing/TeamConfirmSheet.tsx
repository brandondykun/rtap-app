import { useRouter } from 'expo-router';
import { useRef, useState } from 'react';

import { FormSheet } from '@/components/ui/FormSheet';
import { SheetConfirm } from '@/components/ui/SheetPoints';
import { useCommandContext } from '@/lib/db/command-context-provider';
import { useAccount } from '@/stores/account';
import { useToast } from '@/stores/toast';

import { removeMember, stopLocationsOnServer } from './api';
import { leave } from './departures';
import { syncLeaveCopy } from './sync-to-cloud';
import { END_CONFIRM, FORCE_REMOVE, REMOVE, KEEP_A_COPY, LEAVE_POINTS, LEAVE_WITHOUT_COPY, STOP_LOCATIONS, leaveMessages, leaveTitle, sharingMessage } from './messages';
import { useSharingAnswers } from './sharing-answers';
import { endMission } from './start-mission';

/** What Team asks first, in this sheet: End sharing (the host), Leave (a member), Remove or Force remove a member (the host), Stop everyone's location sharing (the host). */
export type TeamConfirmKind = 'end' | 'leave' | 'remove' | 'force_remove' | 'stop_locations';

/**
 * A form sheet over Team (like Start with…) that asks before End sharing, Leave or Force remove, as points, then does
 * it here: a failure shows under the points and the sheet stays to try again. End's answer goes to Team's card at once
 * (as Start with… does); Leave closes Team and the mission's map for Missions, and the copy when one was kept.
 */
export function TeamConfirmSheet({
  kind,
  missionId,
  mission,
  member,
}: {
  kind: TeamConfirmKind;
  missionId: string;
  /** The mission's name. */
  mission: string;
  /** Remove and Force remove: the member's public id and the name Team shows for them. */
  member?: { publicId: string; name: string };
}) {
  const ctx = useCommandContext();
  const router = useRouter();
  const myPublicId = useAccount((s) => s.user?.public_id ?? null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const done = useRef(false);
  const close = () => {
    if (done.current) return;
    done.current = true;
    router.back();
  };
  const go = async (fn: () => Promise<void>) => {
    if (busy || done.current) return;
    setBusy(true);
    setError(null);
    try {
      await fn();
    } finally {
      setBusy(false);
    }
  };

  const end = () =>
    go(async () => {
      const r = await endMission(missionId).catch(() => null);
      if (!r?.ok) return setError(sharingMessage(r?.error ?? { code: 'unknown', message: '' }, 'end'));
      useSharingAnswers.getState().publish(missionId, r.value);
      close();
    });

  // Turns everyone's location sharing off; the host's own switch follows through the synced stop.
  const stopLocations = () =>
    go(async () => {
      const r = await stopLocationsOnServer(missionId).catch(() => null);
      if (!r?.ok) return setError(sharingMessage(r?.error ?? { code: 'unknown', message: '' }, 'stopLocations'));
      useToast.getState().show(STOP_LOCATIONS.done, 'info');
      close();
    });

  const removeIt = (force: boolean) =>
    go(async () => {
      if (!member) return close();
      const r = await removeMember(missionId, member.publicId, force).catch(() => null);
      // Already gone: nothing left to confirm, so the sheet goes and a toast says so.
      if (r && !r.ok && r.error.code === 'not_found') {
        useToast.getState().show(sharingMessage(r.error, 'remove'));
        return close();
      }
      if (!r?.ok) return setError(sharingMessage(r?.error ?? { code: 'unknown', message: '' }, 'remove'));
      close();
    });

  // A copy, if kept, is made first and stays if leaving fails. Left, Team and the left mission's map close: back to the
  // Missions list, and on to the copy when there is one.
  const toMissions = (copyId: string | null) => {
    done.current = true;
    router.dismissTo('/');
    if (copyId) router.push({ pathname: '/missions/[missionId]', params: { missionId: copyId } });
  };
  const leaveIt = (keepCopy: boolean) =>
    go(async () => {
      let r: Awaited<ReturnType<typeof leave>>;
      try {
        r = await leave(ctx.db, missionId, myPublicId, { keepCopy });
      } catch (e) {
        console.error('[sharing] leave', e);
        return setError(leaveMessages.unexpected(mission));
      }
      // No longer in it (the mission is now hidden): nothing to confirm, so a toast says so and Team goes.
      if (!r.ok && r.error.code === 'not_found') {
        useToast.getState().show(r.error.message, 'info');
        return toMissions(null);
      }
      if (!r.ok) return setError(r.error.message);
      // The copy, synced with a subscription, is on the account's other devices too (they make none of their own).
      if (r.value) void syncLeaveCopy(ctx, r.value).catch((e) => console.warn('[sharing] leave: copy not synced', e));
      toMissions(r.value ?? null);
    });

  const title =
    kind === 'end'
      ? END_CONFIRM.title
      : kind === 'leave'
        ? leaveTitle(mission)
        : kind === 'stop_locations'
          ? STOP_LOCATIONS.title
          : kind === 'remove'
            ? REMOVE.title
            : FORCE_REMOVE.title;
  return (
    <FormSheet testID="team-confirm" title={title} onClose={close}>
      {kind === 'end' ? (
        <SheetConfirm
          points={END_CONFIRM.points}
          confirm={{ label: END_CONFIRM.confirm, tone: 'danger', icon: 'stop', disc: true, onPress: () => void end() }}
          onCancel={close}
          error={error}
          busy={busy}
        />
      ) : kind === 'leave' ? (
        <SheetConfirm
          points={LEAVE_POINTS}
          confirm={{ label: KEEP_A_COPY, tone: 'accent', icon: 'content-copy', onPress: () => void leaveIt(true) }}
          second={{ label: LEAVE_WITHOUT_COPY, icon: 'logout', onPress: () => void leaveIt(false) }}
          onCancel={close}
          error={error}
          busy={busy}
        />
      ) : kind === 'stop_locations' ? (
        <SheetConfirm
          points={STOP_LOCATIONS.points(mission)}
          confirm={{ label: STOP_LOCATIONS.confirm, tone: 'danger', icon: 'map-marker-off-outline', onPress: () => void stopLocations() }}
          onCancel={close}
          error={error}
          busy={busy}
        />
      ) : kind === 'remove' ? (
        <SheetConfirm
          points={REMOVE.points(member?.name ?? 'This member', mission)}
          confirm={{ label: REMOVE.confirm, tone: 'danger', icon: 'account-remove-outline', onPress: () => void removeIt(false) }}
          onCancel={close}
          error={error}
          busy={busy}
        />
      ) : (
        <SheetConfirm
          points={FORCE_REMOVE.points(member?.name ?? 'This member', mission)}
          confirm={{ label: FORCE_REMOVE.confirm, tone: 'danger', icon: 'account-remove-outline', onPress: () => void removeIt(true) }}
          onCancel={close}
          error={error}
          busy={busy}
        />
      )}
    </FormSheet>
  );
}
