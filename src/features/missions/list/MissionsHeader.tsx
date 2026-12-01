import { useState, type ReactNode } from 'react';
import { Keyboard, Pressable, Text, View } from 'react-native';
import Animated from 'react-native-reanimated';

import { Icon } from '@/components/ui/Icon';
import { Reveal } from '@/components/ui/Reveal';
import { TextField } from '@/components/ui/TextField';
import { AppMenuButton } from '@/features/app-menu/AppMenuButton';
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
  /** Scan to join: opens the scanner for a mission's code. Left out while signed out. */
  onScan?: () => void;
  /** Dev-only buttons. */
  extra?: ReactNode;
  /**
   * Landscape: a little closer to the top of the screen (in line with RTAP in the account column), and ☰ (the app menu)
   * at the end of the row, the top right of the screen; portrait has it in the account panel above.
   */
  landscape?: boolean;
};

/** MISSIONS, search, Scan to join, New and (landscape) ☰, and the search field while searching: the pinned top of the missions. */
export function MissionsHeader({ showControls, query, onQuery, onNew, onScan, extra, landscape = false }: Props) {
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
        {onScan && !searching ? (
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Scan to join"
            onPress={onScan}
            className="h-11 w-11 items-center justify-center rounded-xl border border-border bg-surface-raised active:opacity-60">
            <Icon name="qrcode-scan" size={22} color={colors.text} />
          </Pressable>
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

/** ON THIS DEVICE · how many, and the sort, Recent or Oldest: the top of the scrolling missions (not shown while searching). */
export function MissionsSortRow({ count, sort, onSort }: { count: number; sort: MissionSort; onSort: (sort: MissionSort) => void }) {
  const { colors } = useTheme();
  return (
    <View testID="missions-sort-row" className="flex-row items-center gap-3 pt-1">
      <Text
        testID="missions-on-device"
        accessibilityLabel={`On this device, ${count} ${count === 1 ? 'mission' : 'missions'}`}
        className="flex-1 font-mono-bold text-[11px] tracking-[3px] text-text-muted">
        {`ON THIS DEVICE · ${count}`}
      </Text>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={`Sort: ${SORT_LABEL[sort]}`}
        onPress={() => onSort(NEXT_SORT[sort])}
        hitSlop={12}
        className="active:opacity-60 flex-row items-center gap-1.5">
        <Icon name="swap-vertical" size={20} color={colors['text-muted']} />
        <Text className="text-base font-bold text-text">{SORT_LABEL[sort]}</Text>
        <Icon name="chevron-down" size={20} color={colors['text-muted']} />
      </Pressable>
    </View>
  );
}

const FILTER_LABEL: Record<MissionFilter, string> = { all: 'All', shared: 'Shared', personal: 'Personal' };

/**
 * All, Shared and Personal, each with its count: which missions the list shows. One at a time; the chosen pill is
 * outlined and filled in amber, like the Layers menu's unit filter.
 */
export function MissionsFilterRow({ counts, filter, onFilter }: { counts: Record<MissionFilter, number>; filter: MissionFilter; onFilter: (filter: MissionFilter) => void }) {
  return (
    <View testID="missions-filter" className="flex-row gap-1.5">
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
            className={`h-9 flex-row items-center justify-center gap-1.5 rounded-full border px-4 active:opacity-60 ${selected ? 'border-accent bg-accent-selected' : 'border-border'}`}>
            <Text className={`text-sm font-semibold ${selected ? 'text-accent' : 'text-text'}`}>{FILTER_LABEL[key]}</Text>
            <Text className={`font-mono text-xs ${selected ? 'text-accent' : 'text-text-muted'}`}>{n}</Text>
          </Pressable>
        );
      })}
    </View>
  );
}
