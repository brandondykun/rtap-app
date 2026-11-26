import { useIsFocused, useRouter } from 'expo-router';
import { useCallback, useEffect, useState } from 'react';
import { View } from 'react-native';

import { getMapboxToken } from '@/config/env';
import { openMission, type OpenMissionResult } from '@/features/missions/open-mission';
import { dismissMissionNotices, observeMissionGone, type MissionGone } from '@/features/sharing/mission-gone';
import { MissionGoneDialog } from '@/features/sharing/ui/MissionGoneDialog';
import type { CommandContext } from '@/lib/db/command-context';
import { useCommandContext } from '@/lib/db/command-context-provider';

import { MissingTokenScreen } from './MissingTokenScreen';
import { MissionMap } from './MissionMap';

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

  // Gone while open (removed, deleted, left on another phone): a popup says so and offers the copy or Missions. Held once
  // seen, with its database, so sync taking the original off the phone doesn't close it before the user answers.
  const [held, setHeld] = useState<{ ctx: CommandContext; gone: MissionGone } | null>(null);
  useEffect(() => {
    const sub = observeMissionGone(ctx.db, missionId).subscribe({
      next: (gone) => {
        if (gone) setHeld((h) => (h?.ctx === ctx ? h : { ctx, gone }));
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

  if (!getMapboxToken()) return <MissingTokenScreen onBack={leave} />;
  if (opened === null || opened.status === 'missing') return <View className="flex-1 bg-surface" />;
  return (
    <>
      <MissionMap missionId={missionId} savedCamera={opened.camera} focused={focused} />
      <MissionGoneDialog gone={focused ? gone : null} onOpenCopy={() => answer('copy')} onMissions={() => answer('missions')} />
    </>
  );
}
