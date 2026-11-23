import { useFocusEffect, useIsFocused, useRouter } from 'expo-router';
import { useCallback, useEffect, useRef, useState } from 'react';
import { FlatList, Pressable, Text, useWindowDimensions, View } from 'react-native';
import type { SwipeableMethods } from 'react-native-gesture-handler/ReanimatedSwipeable';
import Animated, { useAnimatedStyle } from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { ConfirmDialog } from '@/components/ui/ConfirmDialog';
import { Backdrop } from '@/features/account/ui/AuthScreen';
import { Icon } from '@/components/ui/Icon';
import { Toast } from '@/components/ui/Toast';
import { PERF_SEED_COUNT, seedPerformanceMission } from '@/features/dev/commands';
import { DevMenu } from '@/features/dev/DevMenu';
import { notifySuccess } from '@/features/feedback/feedback';
import { GAP, isLandscape } from '@/features/map/layout';
import { useObservable } from '@/hooks/use-observable';
import { useScrolled } from '@/hooks/use-scrolled';
import { useCommandContext } from '@/lib/db/command-context-provider';
import { usePhoneAccounts } from '@/stores/phone-accounts';
import { useProfile } from '@/stores/profile';
import { useSettings } from '@/stores/settings';
import { useToast } from '@/stores/toast';
import { useTheme } from '@/theme/ThemeProvider';

import { deleteMission } from './commands';
import { formatCategoryCounts } from './format';
import { useAccountFolded, useCollapseProgress } from './list/account-collapse';
import { MissionCard } from './list/MissionCard';
import { columnWidth, MissionsAccountColumn } from './list/MissionsAccountColumn';
import { MissionsAccountPanel } from './list/MissionsAccountPanel';
import { MissionsHeader, MissionsSortRow } from './list/MissionsHeader';
import { filterMissions, NO_COUNTS, pinnedMission, sortMissions } from './mission-list';
import { observeCountsByMission, observeMissionSummaries, type CategoryCounts, type MissionSummary } from './repository';

const NO_COUNT_MAP: ReadonlyMap<string, CategoryCounts> = new Map();
/** The landscape account column's share of the width. */
const ACCOUNT_COLUMN = 0.32;
/** Landscape side padding (points): the missions' gap from the divider and from the right safe-area edge (room for the scrollbar). */
const LIST_LEFT = 20;
const LIST_RIGHT = 12;

export function MissionsScreen() {
  const ctx = useCommandContext();
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const { width, height } = useWindowDimensions();
  const landscape = isLandscape(width, height);
  const focused = useIsFocused();

  // First launch: ask for a callsign once (the sheet marks it answered as it opens).
  useEffect(() => {
    if (!useProfile.getState().callsignPrompted) router.push('/callsign');
  }, [router]);
  const missions = useObservable<MissionSummary[] | null>(() => observeMissionSummaries(ctx.db), null, [ctx]);
  const idsKey = (missions ?? []).map((m) => m.id).join(',');
  const counts = useObservable(() => observeCountsByMission(ctx.db, idsKey ? idsKey.split(',') : []), NO_COUNT_MAP, [ctx, idsKey]);
  const countsOf = (id: string) => counts.get(id) ?? NO_COUNTS;
  const sort = useSettings((s) => s.missionSort);
  const setSort = useSettings((s) => s.setMissionSort);
  const [search, setQuery] = useState<string | null>(null);
  // With no missions there is nothing to search: the account section and the empty state show (see confirmDelete).
  const query = missions !== null && missions.length === 0 ? null : search;
  const [now, setNow] = useState(Date.now);
  useFocusEffect(
    useCallback(() => {
      setNow(Date.now());
    }, []),
  );

  // After an account switch: say once whose missions are showing, then forget the note.
  // Depends on the note, so one set while the list is showing is seen at once; on a blurred list it waits for focus.
  const switchNote = usePhoneAccounts((s) => s.switchNote);
  useFocusEffect(
    useCallback(() => {
      if (!switchNote) return;
      usePhoneAccounts.getState().setSwitchNote(null);
      useToast.getState().show(`Showing ${switchNote.shown}'s missions. ${switchNote.kept}'s are kept on this phone.`, 'info');
    }, [switchNote]),
  );

  const openCreate = () => router.push('/missions/new');
  const openMission = (missionId: string) => router.push({ pathname: '/missions/[missionId]', params: { missionId } });

  // Swipe-to-delete: one row open at a time, and every delete goes through the confirmation.
  const openRow = useRef<SwipeableMethods | null>(null);
  const [pending, setPending] = useState<{ id: string; name: string; counts: CategoryCounts } | null>(null);
  const [deleteError, setDeleteError] = useState<string | null>(null);
  const deleting = useRef(false);
  const rowOpened = useCallback(
    (row: SwipeableMethods) => {
      if (openRow.current && openRow.current !== row) openRow.current.close();
      openRow.current = row;
    },
    [openRow],
  );
  const openRename = useCallback(
    (missionId: string) => {
      openRow.current?.close();
      router.push({ pathname: '/missions/rename/[missionId]', params: { missionId } });
    },
    [router],
  );
  const askDelete = useCallback(
    (mission: MissionSummary, counts: CategoryCounts) => {
      openRow.current?.close();
      setDeleteError(null);
      setPending({ id: mission.id, name: mission.name, counts });
    },
    [openRow],
  );
  const confirmDelete = async () => {
    if (!pending || deleting.current) return;
    deleting.current = true;
    const result = await deleteMission(ctx, pending.id);
    deleting.current = false;
    if (result.ok) notifySuccess();
    // Deleting the last mission ends a search, so it doesn't reopen when the next mission is made.
    if (result.ok && (missions?.length ?? 0) <= 1) setQuery(null);
    if (result.ok || result.error === 'not_found') setPending(null);
    else setDeleteError('Could not delete the mission. Try again.');
  };

  const seeding = useRef(false);
  const seed = async () => {
    if (seeding.current) return;
    seeding.current = true;
    const result = await seedPerformanceMission(ctx, { count: PERF_SEED_COUNT });
    seeding.current = false;
    if (result.ok) openMission(result.value.missionId);
  };

  const all = missions ?? [];
  const noMissions = missions !== null && missions.length === 0;
  const listScroll = useScrolled();
  const accountColumnWidth = Math.round(width * ACCOUNT_COLUMN);
  // Landscape: the account column folds to a rail, and the backdrop behind it narrows with it.
  const accountProgress = useCollapseProgress(useAccountFolded());
  const backdropStyle = useAnimatedStyle(
    () => ({ width: landscape ? insets.left + columnWidth(accountColumnWidth, accountProgress.get()) : width }),
    [landscape, insets.left, accountColumnWidth, width],
  );
  const lastOpenedId = pinnedMission(all)?.id ?? null;
  const listed = sortMissions(filterMissions(all, query ?? ''), sort);
  const cardProps = (m: MissionSummary) => ({
    mission: m,
    counts: countsOf(m.id),
    now,
    lastOpened: m.id === lastOpenedId,
    onOpen: () => openMission(m.id),
    onRename: () => openRename(m.id),
    onDelete: () => askDelete(m, countsOf(m.id)),
    onOpenActions: rowOpened,
  });

  const header = (
    <MissionsHeader
      count={all.length}
      showControls={all.length > 0}
      query={query}
      onQuery={setQuery}
      onNew={openCreate}
      extra={
        __DEV__ ? (
          <DevMenu
            actions={[
              { label: 'Seed 5k', icon: 'database-plus-outline', onPress: () => void seed() },
              {
                // Shows the first-launch callsign sheet again.
                label: 'Reset callsign',
                icon: 'account-edit-outline',
                onPress: () => {
                  useProfile.getState().resetProfile();
                  router.push('/callsign');
                },
              },
              // Shows the first-launch landing screen again (the missions route sends it there).
              { label: 'Landing', icon: 'rocket-launch-outline', onPress: () => useProfile.getState().resetLanding() },
            ]}
          />
        ) : null
      }
    />
  );
  // Portrait: who is signed in stays put at the top, over a divider, while the missions scroll under it; it steps aside
  // while searching so the field is on top.
  const accountTop =
    landscape || query !== null ? null : (
      <View className="px-4">
        <MissionsAccountPanel />
      </View>
    );

  // The MISSIONS row stays put over the scrolling missions, with a divider under it once they have scrolled.
  const sidePadding = landscape ? { paddingLeft: LIST_LEFT, paddingRight: LIST_RIGHT } : { paddingHorizontal: 16 };
  const missionsPart = (
    // Landscape: a right edge at the safe area, so the divider under the MISSIONS row meets a line instead of stopping short.
    <View testID="missions-part" className={landscape ? 'flex-1 border-r border-border-subtle' : 'flex-1'}>
      <View style={sidePadding}>{header}</View>
      <View testID="missions-header-divider" className={`h-px ${listScroll.scrolled && !noMissions ? 'bg-border-subtle' : 'bg-transparent'}`} />
      {noMissions ? (
        <View className="flex-1" style={sidePadding}>
          <EmptyState onCreate={openCreate} />
        </View>
      ) : (
        <FlatList
          testID="missions-scroll"
          data={missions === null ? [] : listed}
          keyExtractor={(m) => m.id}
          keyboardShouldPersistTaps="handled"
          onScroll={listScroll.onScroll}
          scrollEventThrottle={listScroll.scrollEventThrottle}
          ListHeaderComponent={query === null && missions !== null ? <MissionsSortRow sort={sort} onSort={setSort} /> : null}
          ListEmptyComponent={
            query?.trim() ? <Text className="py-8 text-center text-base text-text-muted">{`No missions match “${query.trim()}”`}</Text> : null
          }
          ListFooterComponent={missions === null ? null : <SwipeHint />}
          // In landscape the side padding is inside the list, so its scrollbar runs in the right gutter, clear of the cards.
          contentContainerStyle={{ ...sidePadding, paddingBottom: insets.bottom + 16, gap: 10 }}
          renderItem={({ item }) => <MissionCard {...cardProps(item)} />}
        />
      )}
    </View>
  );

  return (
    <View testID="missions-screen" className="flex-1 overflow-hidden bg-surface-sunken" style={{ paddingTop: insets.top, paddingLeft: insets.left, paddingRight: insets.right }}>
      {/*
        The account screens' topographic backdrop (the safe-area padding doesn't move it): the whole screen in portrait,
        only the account column in landscape, as on the account screens, whose right side is plain.
      */}
      <Animated.View testID="missions-backdrop" pointerEvents="none" style={[{ position: 'absolute', top: 0, left: 0, height, overflow: 'hidden' }, backdropStyle]}>
        <Backdrop width={landscape ? insets.left + accountColumnWidth : width} height={height} />
      </Animated.View>
      {landscape ? (
        <View className="flex-1 flex-row">
          <MissionsAccountColumn width={accountColumnWidth} progress={accountProgress} bottomInset={insets.bottom} />
          <View className="flex-1">{missionsPart}</View>
        </View>
      ) : (
        <>
          {accountTop}
          {missionsPart}
        </>
      )}
      {/*
        Toasts (the switch note, the picker's failure) at the top, clear of the safe areas. Only while
        the list is on top: a mission's map shows its own, and leaving the list drops the one showing here.
      */}
      {focused ? (
        <View testID="missions-toast" pointerEvents="box-none" style={{ position: 'absolute', top: 0, left: insets.left, right: insets.right, bottom: 0 }}>
          <Toast top={insets.top + GAP} landscape={landscape} />
        </View>
      ) : null}
      <ConfirmDialog
        visible={pending !== null}
        title="Delete mission?"
        message={pending ? `Delete ${pending.name} and its ${formatCategoryCounts(pending.counts, ' and ')}? This can't be undone.` : ''}
        confirmLabel="Delete"
        onConfirm={() => void confirmDelete()}
        onCancel={() => setPending(null)}
        error={deleteError}
      />
    </View>
  );
}

function SwipeHint() {
  const { colors } = useTheme();
  return (
    <View className="mt-4 flex-row items-center justify-center gap-2">
      <Icon name="chevron-left" size={18} color={colors['text-muted']} />
      <Text className="text-sm text-text-muted">Swipe a mission for edit & delete</Text>
    </View>
  );
}

function EmptyState({ onCreate }: { onCreate: () => void }) {
  return (
    <View className="flex-1 items-center justify-center gap-3 px-4 pb-8">
      <Text className="text-lg font-semibold text-text">No missions yet</Text>
      <Text className="text-center text-sm text-text-muted">
        A mission is a map for one operation or training day. Create one to start placing points.
      </Text>
      <Pressable accessibilityRole="button" onPress={onCreate} className="active:opacity-60 mt-2 rounded-xl bg-accent px-6 py-3">
        <Text className="font-bold text-on-accent">Create mission</Text>
      </Pressable>
    </View>
  );
}
