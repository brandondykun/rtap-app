import { useState, type ReactNode } from 'react';
import { Keyboard, Pressable, ScrollView, Text, View } from 'react-native';
import Animated from 'react-native-reanimated';

import { Icon, type IconName } from '@/components/ui/Icon';
import { Reveal } from '@/components/ui/Reveal';
import { TextField } from '@/components/ui/TextField';
import { AppMenuButton } from '@/features/app-menu/AppMenuButton';
import { MISSION_KINDS, type MissionKind } from '@/features/sharing/messages';
import type { MissionFilter, MissionSort } from '@/stores/settings';
import { useTheme } from '@/theme/ThemeProvider';

const SORT_LABEL: Record<MissionSort, string> = { recent: 'Recent', oldest: 'Oldest' };
const NEXT_SORT: Record<MissionSort, MissionSort> = { recent: 'oldest', oldest: 'recent' };
/** Search fades out as its field opens, and back as it closes. */
const SEARCH_BUTTON_FADE_MS = 200;

type Props = {
  /** Sorting, search and New only make sense with missions to show. */
  showControls: boolean;
  /** null when not searching. */
  query: string | null;
  onQuery: (query: string | null) => void;
  onNew: () => void;
  /** Dev-only buttons. */
  extra?: ReactNode;
  /**
   * Landscape: a little closer to the top of the screen (in line with RTAP in the account column), and ☰ (the app menu)
   * at the end of the row, the top right of the screen; portrait has it in the account panel above.
   */
  landscape?: boolean;
};

/** MISSIONS, search, New and (landscape) ☰, and the search field while searching: the pinned top of the missions. */
export function MissionsHeader({ showControls, query, onQuery, onNew, extra, landscape = false }: Props) {
  const { colors } = useTheme();
  const searching = query !== null;
  // The last search, shown in the field while it closes.
  const [lastQuery, setLastQuery] = useState(query ?? '');
  if (query !== null && query !== lastQuery) setLastQuery(query);
  return (
    // While searching little of the screen shows above the keyboard: a tap anywhere on the header that isn't a control
    // closes it. pressed-feedback-exempt: the header's background, not a visible control.
    <Pressable testID="missions-header" accessible={false} onPress={Keyboard.dismiss} className={`pb-3 ${landscape ? 'pt-[6px]' : 'pt-4'}`}>
      {/* As tall as the buttons (h-11) even while search is hidden for searching, so nothing in the row moves. */}
      <View testID="missions-header-row" className="min-h-11 flex-row items-center gap-3">
        <View testID="missions-title-row" className="flex-1 flex-row items-center gap-x-3">
          {/* The dev button sits beside the title, outside it, so neither its icon nor the blank left when it hides can move it. */}
          <View testID="missions-title-text" className="shrink">
            <Text accessibilityRole="header" className="font-mono-bold text-[28px] leading-[34px] tracking-[1px] text-text">
              MISSIONS
            </Text>
          </View>
          {extra}
        </View>
        {showControls ? (
          // Fades out in place while searching (its slot stays, so New doesn't move), and back when search closes.
          <Animated.View
            testID="missions-search-button"
            style={{ opacity: searching ? 0 : 1, transitionProperty: 'opacity', transitionDuration: SEARCH_BUTTON_FADE_MS }}
            pointerEvents={searching ? 'none' : 'auto'}
            accessibilityElementsHidden={searching}
            importantForAccessibility={searching ? 'no-hide-descendants' : 'auto'}>
            <Pressable
              accessibilityRole="button"
              accessibilityLabel="Search missions"
              onPress={() => onQuery('')}
              className="h-11 w-11 items-center justify-center rounded-xl border border-border bg-surface-raised active:opacity-60">
              <Icon name="magnify" size={24} color={colors.text} />
            </Pressable>
          </Animated.View>
        ) : null}
        {showControls ? (
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="New mission"
            onPress={onNew}
            className="h-11 flex-row items-center gap-1 rounded-xl bg-accent px-4 active:opacity-60">
            <Icon name="plus" size={22} color={colors['on-accent']} />
            <Text className="text-base font-bold text-on-accent">New</Text>
          </Pressable>
        ) : null}
        {landscape ? <AppMenuButton /> : null}
      </View>
      {/* The search field opens under the title row, pushing the missions down, and closes back up. */}
      <Reveal testID="missions-search" shown={showControls && searching}>
        <View className="flex-row items-center gap-2 pt-4">
          <View className="flex-1">
            <TextField
              autoFocus
              // While it closes, it keeps showing what was searched rather than blanking.
              value={query ?? lastQuery}
              onChangeText={onQuery}
              placeholder="Search by name"
              accessibilityLabel="Search by name"
              returnKeyType="search"
            />
          </View>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Cancel"
            onPress={() => {
              // The keyboard goes with the field, not after it has closed.
              Keyboard.dismiss();
              onQuery(null);
            }}
            hitSlop={8}
            className="active:opacity-60 px-2">
            <Text className="text-base font-semibold text-text">Cancel</Text>
          </Pressable>
        </View>
      </Reveal>
    </Pressable>
  );
}

const KIND_ICON: Record<MissionKind, IconName> = { hosting: 'access-point', joined: 'account-multiple-outline', local: 'account-outline' };
const FILTER_LABEL: Record<MissionFilter, string> = { all: 'All', hosting: MISSION_KINDS.hosting.pill, joined: MISSION_KINDS.joined.pill, local: MISSION_KINDS.local.pill };

/**
 * All, Hosting, Joined and Personal, each with its count, on one line (scrolling sideways when it doesn't fit), and the sort, Recent or Oldest, at the end of the row. The chosen pill is outlined and filled in amber, like the
 * Layers menu's unit filter.
 */
export function MissionsFilterRow({
  counts,
  filter,
  onFilter,
  sort,
  onSort,
}: {
  counts: Record<MissionFilter, number>;
  filter: MissionFilter;
  onFilter: (filter: MissionFilter) => void;
  sort: MissionSort;
  onSort: (sort: MissionSort) => void;
}) {
  const { colors } = useTheme();
  return (
    <View testID="missions-filter-row" className="flex-row items-center gap-1.5">
      {/* One line always: the pills fit on most devices, and scroll sideways when they don't (a narrow device, larger text). */}
      <ScrollView
        testID="missions-filter"
        horizontal
        showsHorizontalScrollIndicator={false}
        keyboardShouldPersistTaps="handled"
        className="flex-1"
        contentContainerClassName="gap-1.5">
        {(Object.keys(FILTER_LABEL) as MissionFilter[]).map((key) => {
          const selected = key === filter;
          const n = counts[key];
          return (
            <Pressable
              key={key}
              testID={`missions-filter-${key}`}
              accessibilityRole="button"
              accessibilityLabel={`${FILTER_LABEL[key]}, ${n} ${n === 1 ? 'mission' : 'missions'}`}
              accessibilityState={{ selected }}
              onPress={() => onFilter(key)}
              hitSlop={{ top: 4, bottom: 4 }}
              className={`h-9 flex-row items-center justify-center gap-1.5 rounded-full border px-3 active:opacity-60 ${selected ? 'border-accent bg-accent-selected' : 'border-border'}`}>
              <Text className={`text-sm font-semibold ${selected ? 'text-accent' : 'text-text'}`}>{FILTER_LABEL[key]}</Text>
              <Text className={`font-mono text-xs ${selected ? 'text-accent' : 'text-text-muted'}`}>{n}</Text>
            </Pressable>
          );
        })}
      </ScrollView>
      <Pressable
        testID="missions-sort"
        accessibilityRole="button"
        accessibilityLabel={`Sort: ${SORT_LABEL[sort]}. Tap for ${SORT_LABEL[NEXT_SORT[sort]]}`}
        onPress={() => onSort(NEXT_SORT[sort])}
        hitSlop={4}
        className="h-9 w-11 items-center justify-center rounded-xl border border-border active:opacity-60">
        <Icon name="swap-vertical" size={20} color={colors.text} />
      </Pressable>
    </View>
  );
}

/** A group's heading in the list: its icon, HOSTING · 2, and what the group is. */
/** A group's heading: its icon, name and count, what it is, and at the right an `action` (Joined's + Join). */
export function MissionsSectionHeader({ kind, count, action }: { kind: MissionKind; count: number; action?: { label: string; onPress: () => void } }) {
  const { colors } = useTheme();
  const k = MISSION_KINDS[kind];
  return (
    <View testID={`missions-section-${kind}`} className="gap-1 pb-1 pt-3">
      <View className="min-h-8 flex-row items-center gap-2">
        <Icon name={KIND_ICON[kind]} size={16} color={colors['text-muted']} />
        <Text accessibilityRole="header" accessibilityLabel={`${k.heading}: ${count} ${count === 1 ? 'mission' : 'missions'}`} className="flex-1 font-mono-bold text-[11px] tracking-[3px] text-text">
          {`${k.heading.toUpperCase()}  ·  ${count}`}
        </Text>
        {action ? (
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={action.label}
            onPress={action.onPress}
            hitSlop={8}
            className="h-8 flex-row items-center gap-1 rounded-lg border border-border bg-surface-raised px-2.5 active:opacity-60">
            <Icon name="plus" size={16} color={colors.text} />
            <Text className="text-sm font-bold text-text">{action.label}</Text>
          </Pressable>
        ) : null}
      </View>
      <Text className="text-sm text-text-muted">{k.hint}</Text>
    </View>
  );
}
