import { useNavigation, useRouter } from 'expo-router';
import { useEffect, useRef, useState } from 'react';
import { Pressable, Text, View } from 'react-native';

import { FormSheet } from '@/components/ui/FormSheet';
import { useCommandContext } from '@/lib/db/command-context-provider';

import { GO_TO_MISSIONS, missionGoneText, OPEN_MY_COPY } from './messages';
import { dismissMissionNotices, observeMissionGone } from './mission-gone';

type Props = { missionId: string; reason: string; name: string; copyId: string | null };

/**
 * Over the map of a mission that has gone: what happened (never who did it) and where to go. Go to Missions, and Open my
 * copy (amber) when a copy is on the device. There's no staying on a mission that's no longer yours, so no ✕ or Cancel:
 * the sheet closed any other way (a swipe, the back button) goes to Missions too. Either way its notices are read.
 */
export function MissionGoneSheet({ missionId, reason, name, copyId: openedWith }: Props) {
  const { db } = useCommandContext();
  const router = useRouter();
  const navigation = useNavigation();
  // A copy made after the sheet opened (its departure handled after the mission was hidden) is offered too.
  const [copyId, setCopyId] = useState(openedWith);
  useEffect(() => {
    const sub = observeMissionGone(db, missionId).subscribe({
      next: (gone) => {
        if (gone?.copyId) setCopyId(gone.copyId);
      },
      error: (error) => console.error('[sharing] mission gone watch', error),
    });
    return () => sub.unsubscribe();
  }, [db, missionId]);

  const answered = useRef(false);
  const read = () => void dismissMissionNotices(db, missionId, Date.now()).catch((error) => console.error('[sharing] dismiss failed', error));
  const toMissions = () => {
    if (router.canGoBack()) router.back();
    else router.replace('/');
  };
  // Closes the sheet without its slide, then goes on from the map behind it.
  const answer = (to: 'copy' | 'missions') => {
    if (answered.current) return;
    answered.current = true;
    read();
    navigation.setOptions({ animation: 'none' });
    requestAnimationFrame(() => {
      router.back();
      if (to === 'copy' && copyId) router.replace({ pathname: '/missions/[missionId]', params: { missionId: copyId } });
      else toMissions();
    });
  };
  // Gone without an answer: the sheet is already off, so only the map behind it goes.
  useEffect(
    () => () => {
      if (answered.current) return;
      answered.current = true;
      read();
      toMissions();
    },
    // Runs once, on the way out.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [],
  );

  const text = missionGoneText(reason, name, copyId !== null);
  return (
    <FormSheet testID="mission-gone" title={text.title} onClose={() => answer('missions')}>
      <View className="gap-3 pb-2">
        <Text className="text-base text-text-muted">{text.message}</Text>
        <View className="mt-2 flex-row gap-3">
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={GO_TO_MISSIONS}
            onPress={() => answer('missions')}
            className={`h-12 flex-1 items-center justify-center rounded-xl px-4 active:opacity-60 ${copyId ? 'border border-border bg-surface-raised' : 'bg-accent'}`}>
            <Text className={`text-base font-bold ${copyId ? 'text-text' : 'text-on-accent'}`}>{GO_TO_MISSIONS}</Text>
          </Pressable>
          {copyId ? (
            <Pressable
              accessibilityRole="button"
              accessibilityLabel={OPEN_MY_COPY}
              onPress={() => answer('copy')}
              className="h-12 flex-1 items-center justify-center rounded-xl bg-accent px-4 active:opacity-60">
              <Text className="text-base font-bold text-on-accent">{OPEN_MY_COPY}</Text>
            </Pressable>
          ) : null}
        </View>
      </View>
    </FormSheet>
  );
}
