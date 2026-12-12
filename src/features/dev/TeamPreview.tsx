import { router } from 'expo-router';
import { useMemo, useState } from 'react';
import { Pressable, ScrollView, Text, useWindowDimensions, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { DRAWER_FRACTION, DRAWER_MAX_WIDTH, DRAWER_MIN_WIDTH } from '@/components/menu/panel-geometry';
import { TeamView } from '@/features/team/menus/TeamMenu';

import { TEAM_PREVIEW_LABELS, TEAM_PREVIEW_STATES, teamSample, type TeamPreviewState } from './team-samples';

/**
 * Development builds only (its route renders it under `__DEV__`): the Team menu as drawn, on sample members, in each
 * of its states. Nothing is read from or written to the database or the server; rows and Manage team open nothing.
 */
export function TeamPreview() {
  const insets = useSafeAreaInsets();
  const { width, height } = useWindowDimensions();
  const [state, setState] = useState<TeamPreviewState>('all');
  const [query, setQuery] = useState('');
  const [searchOpen, setSearchOpen] = useState(false);
  // The samples are timed from when the preview opened.
  const [now] = useState(() => Date.now());
  const sample = useMemo(() => teamSample(state, now), [state, now]);
  // As wide as the menu: the whole screen in portrait, the drawer's width in landscape.
  const columnWidth = width > height ? Math.min(DRAWER_MAX_WIDTH, Math.max(DRAWER_MIN_WIDTH, width * DRAWER_FRACTION)) : width;

  return (
    <View testID="team-preview" className="flex-1 bg-surface" style={{ paddingTop: insets.top, paddingLeft: insets.left }}>
      <ScrollView horizontal showsHorizontalScrollIndicator={false} className="grow-0" contentContainerClassName="gap-2 px-4 py-2">
        {TEAM_PREVIEW_STATES.map((s) => (
          <Pressable
            key={s}
            accessibilityRole="button"
            accessibilityState={{ selected: s === state }}
            onPress={() => setState(s)}
            className={`active:opacity-60 rounded-full border px-3 py-1.5 ${s === state ? 'border-accent bg-accent-selected' : 'border-border bg-surface-raised'}`}>
            <Text className={`text-sm font-semibold ${s === state ? 'text-accent' : 'text-text'}`}>{TEAM_PREVIEW_LABELS[s]}</Text>
          </Pressable>
        ))}
      </ScrollView>
      <ScrollView className="flex-1 border-t border-border-subtle" style={{ width: columnWidth }} contentContainerStyle={{ paddingBottom: insets.bottom + 16 }} keyboardShouldPersistTaps="handled">
        <TeamView
          ready
          {...sample}
          search={{ query, setQuery, open: searchOpen, setOpen: setSearchOpen }}
          onClose={() => router.back()}
          onManage={() => {}}
          onCenter={() => {}}
        />
      </ScrollView>
    </View>
  );
}
