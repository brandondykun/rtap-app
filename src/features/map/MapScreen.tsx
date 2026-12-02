import { useIsFocused, useRouter } from 'expo-router';
import { useCallback, useEffect, useRef, useState } from 'react';
import { View } from 'react-native';

import { LoadingSpinner } from '@/components/ui/LoadingSpinner';
import { getMapboxToken } from '@/config/env';
import { openMission, type OpenMissionResult } from '@/features/missions/open-mission';
import { dismissMissionNotices, observeMissionGone, type MissionGone } from '@/features/sharing/mission-gone';
import { MissionGoneDialog } from '@/features/sharing/ui/MissionGoneDialog';
import { STOPPED_WHILE_OPEN } from '@/features/sharing/messages';
import { useMissionAccess } from '@/features/sharing/use-mission-access';
import type { CommandContext } from '@/lib/db/command-context';
import { useCommandContext } from '@/lib/db/command-context-provider';
import { useToast } from '@/stores/toast';

import { MissingTokenScreen } from './MissingTokenScreen';
import { MissionMap } from './MissionMap';

/** How long the map waits (ms) for a copy made on the account's other phone to sync here before going back to Missions. */
export const leftElsewhere = { copyWaitMs: 15_000 };


/** Loads the mission before the map mounts; unknown or deleted missions return to the list. */
export function MapScreen({ missionId }: { missionId: string }) {
  const ctx = useCommandContext();
  const router = useRouter();
  // Kept with the database it was read from: after an account switch the old result no longer counts, so the map
  // unmounts on the same render as the swap and its cleanups save to the old file, never the new one.
  const [loaded, setLoaded] = useState<{ ctx: CommandContext; result: OpenMissionResult } | null>(null);
  const opened = loaded?.ctx === ctx ? loaded.result : null;

  useEffect(() => {
    let live = true;
    void openMission(ctx, missionId).then((result) => {
      if (live) setLoaded({ ctx, result });
    });
    return () => {
      live = false;
    };
  }, [ctx, missionId]);

  // Pop back to the existing missions list when there is one; replace only if this is the stack root.
  const leave = useCallback(() => {
    if (router.canGoBack()) router.back();
    else router.replace('/');
  }, [router]);

  // Only while on top: an account switch under the account screens leaves this mission missing from the new file,
  // and the sign-in flow takes the app to the list itself. Popping here would close the account screens instead.
  const focused = useIsFocused();
  useEffect(() => {
    if (focused && opened?.status === 'missing') leave();
  }, [focused, opened, leave]);

  // Gone while open (removed, deleted): a popup says so and offers the copy or Missions (left on another phone: below). Held once
  // seen, with its database, so sync taking the original off the phone doesn't close it before the user answers.
  const [held, setHeld] = useState<{ ctx: CommandContext; gone: MissionGone } | null>(null);
  useEffect(() => {
    const sub = observeMissionGone(ctx.db, missionId).subscribe({
      next: (gone) => {
        // Held as first seen, but a copy that turns up later (synced from the account's other phone) is taken in.
        if (gone) setHeld((h) => (h?.ctx === ctx ? (gone.copyId && !h.gone.copyId ? { ctx, gone: { ...h.gone, copyId: gone.copyId, awaitingCopy: false } } : h) : { ctx, gone }));
      },
      error: (error) => console.error('[sharing] mission gone watch', error),
    });
    return () => sub.unsubscribe();
  }, [ctx, missionId]);
  const gone = held?.ctx === ctx ? held.gone : null;
  const answer = (to: 'copy' | 'missions') => {
    void dismissMissionNotices(ctx.db, missionId, Date.now()).catch((error) => console.error('[sharing] dismiss failed', error));
    if (to === 'copy' && gone?.copyId) router.replace({ pathname: '/missions/[missionId]', params: { missionId: gone.copyId } });
    else leave();
  };

  // Left on the account's other phone: the person did it, so no popup. On to the copy (once it has synced here, waiting
  // up to leftElsewhere.copyWaitMs), else back to Missions.
  const elsewhere = gone !== null && (gone.reason === 'left' || gone.reason === 'left_no_copy');
  const copyTo = elsewhere ? gone.copyId : null;
  const waiting = elsewhere && copyTo === null && gone.awaitingCopy;
  useEffect(() => {
    if (!elsewhere || !focused) return;
    if (copyTo) {
      router.replace({ pathname: '/missions/[missionId]', params: { missionId: copyTo } });
      return;
    }
    if (!waiting) {
      leave();
      return;
    }
    const timer = setTimeout(leave, leftElsewhere.copyWaitMs);
    return () => clearTimeout(timer);
  }, [elsewhere, focused, copyTo, waiting, router, leave]);

  // Whether a shared mission runs comes through sync: a member's map turns view only while it doesn't (still syncing, so
  // nothing looks live that isn't), and says so if it stops while open.
  // Only a change after both have been read counts: a mission that was already stopped when the map opened says nothing.
  const { viewOnly, known } = useMissionAccess(missionId);
  const wasViewOnly = useRef<boolean | null>(known ? viewOnly : null);
  useEffect(() => {
    if (!known) return;
    if (viewOnly && wasViewOnly.current === false && focused && gone === null) useToast.getState().show(STOPPED_WHILE_OPEN, 'info');
    wasViewOnly.current = viewOnly;
  }, [viewOnly, known, focused, gone]);

  if (!getMapboxToken()) return <MissingTokenScreen onBack={leave} />;
  // Opening the mission (a moment), or leaving one that's gone: a spinner if it takes a while.
  if (opened === null || opened.status === 'missing') {
    return (
      <View className="flex-1 bg-surface">
        <LoadingSpinner testID="map-loading" label="Opening the mission" fill />
      </View>
    );
  }
  return (
    <>
      <MissionMap missionId={missionId} savedCamera={opened.camera} focused={focused} />
      <MissionGoneDialog gone={focused && !elsewhere ? gone : null} onOpenCopy={() => answer('copy')} onMissions={() => answer('missions')} />
    </>
  );
}
