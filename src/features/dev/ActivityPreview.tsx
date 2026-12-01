import { router } from 'expo-router';
import { useMemo, useState } from 'react';
import { Pressable, ScrollView, Text, useWindowDimensions, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { DRAWER_FRACTION, DRAWER_MAX_WIDTH, DRAWER_MIN_WIDTH } from '@/components/menu/panel-geometry';
import { initials } from '@/features/missions/format';
import { ActivityView } from '@/features/sync/menus/ActivityMenu';
import { useProfile } from '@/stores/profile';

import { activitySample, PREVIEW_LABELS, PREVIEW_STATES, sampleStatus, type PreviewState } from './activity-samples';

/**
 * Development builds only (its route renders it under `__DEV__`): the Activity menu as drawn, on sample data, in each of
 * its states. Nothing is read from or written to the database; Dismiss and Try again only hide a row here, and rows open nothing.
 */
export function ActivityPreview() {
  const insets = useSafeAreaInsets();
  const { width, height } = useWindowDimensions();
  const [state, setState] = useState<PreviewState>('synced');
  const [dismissed, setDismissed] = useState<ReadonlySet<string>>(new Set());
  const selfInitials = initials(useProfile((s) => s.callsign) ?? '');
  // The samples are timed from when the preview opened.
  const [now] = useState(() => Date.now());
  const sample = useMemo(() => activitySample(state, now), [state, now]);
  const fixing = sample.fixing.filter((r) => !dismissed.has(r.itemId));
  // As wide as the menu: the whole screen in portrait, the drawer's width in landscape.
  const columnWidth = width > height ? Math.min(DRAWER_MAX_WIDTH, Math.max(DRAWER_MIN_WIDTH, width * DRAWER_FRACTION)) : width;

  return (
    <View testID="activity-preview" className="flex-1 bg-surface" style={{ paddingTop: insets.top, paddingLeft: insets.left }}>
      <ScrollView horizontal showsHorizontalScrollIndicator={false} className="grow-0" contentContainerClassName="gap-2 px-4 py-2">
        {PREVIEW_STATES.map((s) => (
          <Pressable
            key={s}
            accessibilityRole="button"
            accessibilityState={{ selected: s === state }}
            onPress={() => {
              setState(s);
              setDismissed(new Set());
            }}
            className={`active:opacity-60 rounded-full border px-3 py-1.5 ${s === state ? 'border-accent bg-accent-selected' : 'border-border bg-surface-raised'}`}>
            <Text className={`text-sm font-semibold ${s === state ? 'text-accent' : 'text-text'}`}>{PREVIEW_LABELS[s]}</Text>
          </Pressable>
        ))}
      </ScrollView>
      <View className="flex-1 border-t border-border-subtle" style={{ width: columnWidth, paddingBottom: insets.bottom }}>
        <ActivityView
          key={state}
          {...sample}
          leading={{ label: 'Close', icon: 'close', iconOnly: true, onPress: () => router.back() }}
          fixing={fixing}
          // As in the app: once nothing is left to fix, the badge says what else is true.
          status={sampleStatus(state, fixing.length)}
          onDismiss={sample.canDismiss ? (r) => setDismissed((d) => new Set([...d, r.itemId])) : null}
          onTryAgain={(r) => setDismissed((d) => new Set([...d, r.itemId]))}
          openItem={() => {}}
          selfInitials={selfInitials}
          listProps={null}
        />
      </View>
    </View>
  );
}
