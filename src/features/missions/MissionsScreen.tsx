import { useFocusEffect, useIsFocused, useRouter } from 'expo-router';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { FlatList, Pressable, Text, useWindowDimensions, View } from 'react-native';
import type { SwipeableMethods } from 'react-native-gesture-handler/ReanimatedSwipeable';
import Animated, { useAnimatedStyle } from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { map, of } from 'rxjs';

import { ConfirmDialog } from '@/components/ui/ConfirmDialog';
import { Reveal } from '@/components/ui/Reveal';
import { Backdrop } from '@/components/ui/PageChrome';
import { Icon } from '@/components/ui/Icon';
import { Toast } from '@/components/ui/Toast';
import { MissionsDevMenu } from '@/features/dev/MissionsDevMenu';
import { copyMission } from '@/features/sharing/copy-mission';
import { leave } from '@/features/sharing/departures';
import {
  COPY_FAILED,
  KEEP_A_COPY,
  LEAVE_MESSAGE,
  leaveMessages,
  LEAVE_WITHOUT_COPY,
  leaveTitle,
  LOCKED_MESSAGE,
  OPEN_VIEW_ONLY,
  lockedTitle,
  MAKE_A_COPY,
  NO_PERSONAL_MISSIONS,
  NO_SHARED_MISSIONS,
} from '@/features/sharing/messages';
import { InvitesSection } from '@/features/sharing/InvitesSection';
import { openScanner } from '@/features/sharing/open-scanner';
import { useInvites } from '@/features/sharing/use-invites';
import { watchCallsignNotes } from '@/features/sharing/callsign-notices';
import { dismissNotice, observeNotices, type Notice } from '@/features/sharing/notices';
import { isViewOnly, missionActions, observeMySharedMissions, type MissionShare } from '@/features/sharing/roles';
import { refreshMissionSharing } from '@/features/sharing/use-mission-sharing';
import { useMissionSharingStore } from '@/stores/mission-sharing';
import { observeMissionMarks, observeRefusedMissions, type RefusedMission, type SyncMark } from '@/features/sync/repository';
import { notifySuccess } from '@/features/feedback/feedback';
import { GAP, isLandscape } from '@/features/map/layout';
import { useObservable } from '@/hooks/use-observable';
import { useScrolled } from '@/hooks/use-scrolled';
import { useCommandContext } from '@/lib/db/command-context-provider';
import { retryRestore } from '@/lib/sync/first-copy';
import { useAccount } from '@/stores/account';
import { useInvitesStore } from '@/stores/invites';
import { useLockedMission } from '@/stores/locked-mission';
import { useProfile } from '@/stores/profile';
import { useSettings } from '@/stores/settings';
import { useToast } from '@/stores/toast';
import { useTheme } from '@/theme/ThemeProvider';

import { deleteMission } from './commands';
import { formatCategoryCounts } from './format';
import { useAccountFolded, useCollapseProgress } from './list/account-collapse';
import { MissionCard, RefusedMissionCard } from './list/MissionCard';
import { NoticeCard } from './list/NoticeCard';
import { cardShare, isSharedMission } from './list/SharedTag';
import { columnWidth, MissionsAccountColumn } from './list/MissionsAccountColumn';
import { MissionsAccountPanel } from './list/MissionsAccountPanel';
import { MissionsFilterRow, MissionsHeader, MissionsSortRow } from './list/MissionsHeader';
import { filterMissions, NO_COUNTS, pinnedMission, sortMissions } from './mission-list';
import { observeCountsByMission, observeMissionSummaries, type CategoryCounts, type MissionSummary } from './repository';

const NO_COUNT_MAP: ReadonlyMap<string, CategoryCounts> = new Map();
const NO_MARKS: ReadonlyMap<string, SyncMark> = new Map();
const NO_REFUSED: RefusedMission[] = [];
const NO_NOTICES: Notice[] = [];
const NO_SHARES: ReadonlyMap<string, MissionShare> = new Map();
/** The landscape account column's share of the width. */
const ACCOUNT_COLUMN = 0.32;
/** Landscape side padding (points): the missions' gap from the divider and from the right safe-area edge (room for the scrollbar). */
const LIST_LEFT = 20;
const LIST_RIGHT = 12;

/** How often Missions asks again for invites and join requests while it is on screen. */
export const MISSIONS_INVITES_REFRESH_MS = 15_000;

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
  const visible = useObservable<MissionSummary[] | null>(() => observeMissionSummaries(ctx.db), null, [ctx]);
  // Missions refused even restored: kept on this phone, hidden, and listed where they were until Try again succeeds.
  const refused = useObservable<RefusedMission[]>(() => (ctx.synced ? observeRefusedMissions(ctx.db) : of(NO_REFUSED)), NO_REFUSED, [ctx]);
  // Shared missions this phone no longer has, and why, until dismissed. Departed missions themselves are left off the list.
  const notices = useObservable<Notice[]>(() => observeNotices(ctx.db), NO_NOTICES, [ctx]);
  const refusedById = useMemo(() => new Map(refused.map((r) => [r.rowId, r])), [refused]);
  const missions = useMemo(() => (visible === null ? null : withRefused(visible, refused)), [visible, refused]);
  const idsKey = (missions ?? []).map((m) => m.id).join(',');
  const counts = useObservable(() => observeCountsByMission(ctx.db, idsKey ? idsKey.split(',') : []), NO_COUNT_MAP, [ctx, idsKey]);
  const countsOf = (id: string) => counts.get(id) ?? NO_COUNTS;
  // Every mission's sync mark from one subscription (never one per card); none on a file that doesn't sync.
  const marks = useObservable<ReadonlyMap<string, SyncMark>>(
    // No marks is the same NO_MARKS as the start, so a file that doesn't sync never re-renders the list for them.
    () => observeMissionMarks(ctx.db, ctx.synced).pipe(map((m) => (m.size === 0 ? NO_MARKS : m))),
    NO_MARKS,
    [ctx],
  );
  const sort = useSettings((s) => s.missionSort);
  const setSort = useSettings((s) => s.setMissionSort);
  const chosenFilter = useSettings((s) => s.missionFilter);
  const setFilter = useSettings((s) => s.setMissionFilter);
  const [search, setQuery] = useState<string | null>(null);
  // With no missions there is nothing to search: the account section and the empty state show (see confirmDelete).
  const query = missions !== null && missions.length === 0 ? null : search;
  const [now, setNow] = useState(Date.now);
  useFocusEffect(
    useCallback(() => {
      setNow(Date.now());
    }, []),
  );

  // Invites and join requests: fetched when Missions opens (the root fetches at launch and on foreground), every 15 s while
  // it is on screen, and on pull-down.
  const signedIn = useAccount((s) => s.user !== null);
  const myPublicId = useAccount((s) => s.user?.public_id ?? null);
  // Every shared mission's role and member count, from one query: the shared mark on its card, and only the owner renames
  // or deletes; a member leaves.
  const shares = useObservable(() => observeMySharedMissions(ctx.db, myPublicId), NO_SHARES, [ctx, myPublicId]);
  // A member's shared mission that isn't running (its host stopped it) is view only: a tap asks first, Open (to look) or
  // Make a copy (to keep working on your own). Whether each runs is asked when Missions comes on screen, every
  // MISSIONS_INVITES_REFRESH_MS while it stays, and on pull-down, so a host's Start or End shows within seconds.
  const statuses = useMissionSharingStore((s) => s.statuses);
  const isLocked = (missionId: string) => isViewOnly(shares.get(missionId)?.role ?? 'local', statuses[missionId]?.running ?? null);
  const memberIds = [...shares].filter(([, share]) => share.role === 'member').map(([id]) => id).sort().join(',');
  const refreshSharing = useCallback(async () => {
    if (memberIds) await Promise.all(memberIds.split(',').map((id) => refreshMissionSharing(id)));
  }, [memberIds]);
  useFocusEffect(
    useCallback(() => {
      void refreshSharing();
      const timer = setInterval(() => void refreshSharing(), MISSIONS_INVITES_REFRESH_MS);
      return () => clearInterval(timer);
    }, [refreshSharing]),
  );
  const lockedId = useLockedMission((s) => s.missionId);
  const { refresh: refreshInvites, requests } = useInvites();
  // Approved while Missions is open: the mission arrives through sync, and its waiting request goes with it.
  useEffect(() => {
    if (idsKey) useInvitesStore.getState().settleJoined(new Set(idsKey.split(',')));
  }, [idsKey, requests]);
  const [refreshing, setRefreshing] = useState(false);
  // While on screen it also asks every MISSIONS_INVITES_REFRESH_MS, so an invite or an answer turns up without a pull.
  // A stopgap: invites and requests are to come through sync or a socket instead (see the sharing design).
  useFocusEffect(
    useCallback(() => {
      void refreshInvites();
      const timer = setInterval(() => void refreshInvites(), MISSIONS_INVITES_REFRESH_MS);
      return () => clearInterval(timer);
    }, [refreshInvites]),
  );
  const pullToRefresh = () => {
    setRefreshing(true);
    void Promise.all([refreshInvites(), refreshSharing()]).finally(() => setRefreshing(false));
  };
  // Tells the member once when a mission numbered or kept their callsign (the note is on their own synced row).
  useEffect(() => {
    if (myPublicId === null || !ctx.synced) return;
    return watchCallsignNotes(ctx.db, myPublicId, () => useAccount.getState().user?.preferred_callsign ?? '');
  }, [ctx, myPublicId]);
  const openScan = signedIn ? () => openScanner('mission') : undefined;

  const openCreate = () => router.push('/missions/new');
  const openMission = (missionId: string) => router.push({ pathname: '/missions/[missionId]', params: { missionId } });
  const [copyError, setCopyError] = useState<string | null>(null);
  const copying = useRef(false);
  const askLocked = (missionId: string) => {
    setCopyError(null);
    useLockedMission.getState().show(missionId);
  };
  const copyLocked = async () => {
    const missionId = useLockedMission.getState().missionId;
    const publicId = useAccount.getState().user?.public_id;
    if (copying.current || !missionId || !publicId) return;
    copying.current = true;
    setCopyError(null);
    try {
      const copy = await copyMission(ctx.db, missionId, { purpose: 'manual', userPublicId: publicId, now: Date.now() });
      useLockedMission.getState().clear();
      openMission(copy);
    } catch (error) {
      console.error('[sharing] make a copy failed', error);
      setCopyError(COPY_FAILED);
    } finally {
      copying.current = false;
    }
  };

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
  // Leave (a member's mission): the Team screen's leave flow, with or without a copy, from the same confirmation.
  const [leaving, setLeaving] = useState<{ id: string; name: string } | null>(null);
  const [leaveError, setLeaveError] = useState<string | null>(null);
  const leavingBusy = useRef(false);
  const askLeave = useCallback(
    (mission: MissionSummary) => {
      openRow.current?.close();
      setLeaveError(null);
      setLeaving({ id: mission.id, name: mission.name });
    },
    [openRow],
  );
  const confirmLeave = async (keepCopy: boolean) => {
    if (!leaving || leavingBusy.current) return;
    leavingBusy.current = true;
    setLeaveError(null);
    let result: Awaited<ReturnType<typeof leave>>;
    try {
      result = await leave(ctx.db, leaving.id, myPublicId, { keepCopy });
    } catch (error) {
      console.error('[sharing] leave', error);
      return setLeaveError(leaveMessages.unexpected(leaving.name));
    } finally {
      leavingBusy.current = false;
    }
    // No longer in it (the mission is now hidden): nothing to confirm, so the dialog closes and a toast says so.
    if (!result.ok && result.error.code === 'not_found') {
      useToast.getState().show(result.error.message, 'info');
      return setLeaving(null);
    }
    if (!result.ok) return setLeaveError(result.error.message);
    notifySuccess();
    setLeaving(null);
  };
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
  // A refused mission can't be opened, so it's never the one highlighted.
  const lastOpenedId = pinnedMission(all.filter((m) => !refusedById.has(m.id) && !isLocked(m.id)))?.id ?? null;
  const lockedMission = lockedId !== null && isLocked(lockedId) ? (all.find((m) => m.id === lockedId) ?? null) : null;
  // All / Shared / Personal: shown once any mission is shared; until then (and so for anyone without a subscription)
  // every mission is listed, whatever was chosen before.
  const sharedCount = all.filter((m) => isSharedMission(shares.get(m.id))).length;
  const showFilter = sharedCount > 0;
  const filter = showFilter ? chosenFilter : 'all';
  const inFilter = filter === 'all' ? all : all.filter((m) => isSharedMission(shares.get(m.id)) === (filter === 'shared'));
  const listed = sortMissions(filterMissions(inFilter, query ?? ''), sort);
  const cardProps = (m: MissionSummary) => {
    const share = shares.get(m.id);
    const actions = missionActions(share?.role ?? 'local');
    return {
      mission: m,
      counts: countsOf(m.id),
      mark: marks.get(m.id) ?? null,
      shared: cardShare(share),
      locked: isLocked(m.id),
      now,
      lastOpened: m.id === lastOpenedId,
      onOpen: isLocked(m.id) ? () => askLocked(m.id) : () => openMission(m.id),
      onRename: actions.rename ? () => openRename(m.id) : undefined,
      onDelete: actions.remove === 'delete' ? () => askDelete(m, countsOf(m.id)) : undefined,
      onLeave: actions.remove === 'leave' ? () => askLeave(m) : undefined,
      onOpenActions: rowOpened,
    };
  };

  const header = (
    <MissionsHeader
      showControls={all.length > 0}
      query={query}
      onQuery={setQuery}
      onNew={openCreate}
      onScan={openScan}
      landscape={landscape}
      extra={
        __DEV__ ? <MissionsDevMenu onOpenMission={openMission} /> : null
      }
    />
  );
  // Portrait: who is signed in stays put at the top, over a divider, while the missions scroll under it; while searching
  // only its top row stays, so the field sits near the top.
  const accountTop = landscape ? null : (
    <View className="px-4">
      <MissionsAccountPanel searching={query !== null} />
    </View>
  );

  // Toasts (the picker's failure, the callsign note) at the top, clear of the safe areas. Only while the list is on top: a
  // mission's map shows its own, and leaving the list drops the one showing here. In landscape over the missions part, so
  // the card centers beside the account column.
  const toastHost = focused ? (
    <View
      testID="missions-toast"
      pointerEvents="box-none"
      style={{ position: 'absolute', top: 0, left: landscape ? 0 : insets.left, right: landscape ? 0 : insets.right, bottom: 0 }}>
      {/* In landscape the missions part already starts under the top safe area. */}
      <Toast top={(landscape ? 0 : insets.top) + GAP} landscape={landscape} />
    </View>
  ) : null;

  // The MISSIONS row stays put over the scrolling missions, with a divider under it once they have scrolled.
  const sidePadding = landscape ? { paddingLeft: LIST_LEFT, paddingRight: LIST_RIGHT } : { paddingHorizontal: 16 };
  const noticeCards = (
    <>
      <InvitesSection />
      {notices.length === 0 ? null : (
        <View testID="missions-notices" className="gap-2 pb-2">
          {notices.map((n) => (
            <NoticeCard key={n.id} text={n.text} onDismiss={() => void dismissNotice(ctx.db, n.id, Date.now()).catch(logNoticeError)} />
          ))}
        </View>
      )}
    </>
  );
  const missionsPart = (
    // Landscape: a right edge at the safe area, so the divider under the MISSIONS row meets a line instead of stopping short.
    <View testID="missions-part" className={landscape ? 'flex-1 border-r border-border-subtle' : 'flex-1'}>
      <View style={sidePadding}>{header}</View>
      <View testID="missions-header-divider" className={`h-px ${listScroll.scrolled && !noMissions ? 'bg-border-subtle' : 'bg-transparent'}`} />
      {noMissions ? (
        <View className="flex-1" style={sidePadding}>
          {noticeCards}
          <EmptyState onCreate={openCreate} onScan={openScan} />
        </View>
      ) : (
        <FlatList
          testID="missions-scroll"
          data={missions === null ? [] : listed}
          keyExtractor={(m) => m.id}
          keyboardShouldPersistTaps="handled"
          refreshing={refreshing}
          onRefresh={pullToRefresh}
          // Searching, the keyboard covers most of the screen: dragging the missions puts it away.
          keyboardDismissMode="on-drag"
          onScroll={listScroll.onScroll}
          scrollEventThrottle={listScroll.scrollEventThrottle}
          ListHeaderComponent={
            missions === null ? null : (
              <>
                {query === null ? noticeCards : null}
                {showFilter ? (
                  <MissionsFilterRow counts={{ all: all.length, shared: sharedCount, personal: all.length - sharedCount }} filter={filter} onFilter={setFilter} />
                ) : null}
                <Reveal testID="missions-sort-reveal" shown={query === null}>
                  <MissionsSortRow count={all.length} sort={sort} onSort={setSort} />
                </Reveal>
              </>
            )
          }
          ListEmptyComponent={
            query?.trim() ? (
              <Text className="py-8 text-center text-base text-text-muted">{`No missions match “${query.trim()}”`}</Text>
            ) : missions !== null && filter !== 'all' ? (
              <Text className="py-8 text-center text-base text-text-muted">{filter === 'shared' ? NO_SHARED_MISSIONS : NO_PERSONAL_MISSIONS}</Text>
            ) : null
          }
          ListFooterComponent={missions === null ? null : <SwipeHint />}
          // In landscape the side padding is inside the list, so its scrollbar runs in the right gutter, clear of the cards.
          contentContainerStyle={{ ...sidePadding, paddingBottom: insets.bottom + 16, gap: 10 }}
          renderItem={({ item }) => {
            const r = refusedById.get(item.id);
            return r ? (
              <RefusedMissionCard missionId={r.missionId} name={r.name} counts={r.counts} onTryAgain={() => void retryRestore(ctx.db, r.rowId).catch(logRetryError)} />
            ) : (
              <MissionCard {...cardProps(item)} />
            );
          }}
        />
      )}
      {landscape ? toastHost : null}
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
      {landscape ? null : toastHost}
      <ConfirmDialog
        visible={pending !== null}
        title="Delete mission?"
        message={pending ? `Delete ${pending.name} and its ${formatCategoryCounts(pending.counts, ' and ')}? This can't be undone.` : ''}
        confirmLabel="Delete"
        onConfirm={() => void confirmDelete()}
        onCancel={() => setPending(null)}
        error={deleteError}
      />
      <ConfirmDialog
        visible={leaving !== null}
        title={leaving ? leaveTitle(leaving.name) : ''}
        message={LEAVE_MESSAGE}
        confirmLabel={KEEP_A_COPY}
        tone="accent"
        secondaryLabel={LEAVE_WITHOUT_COPY}
        onSecondary={() => void confirmLeave(false)}
        onConfirm={() => void confirmLeave(true)}
        onCancel={() => setLeaving(null)}
        error={leaveError}
      />
      <ConfirmDialog
        visible={lockedMission !== null}
        title={lockedMission ? lockedTitle(lockedMission.name) : ''}
        message={LOCKED_MESSAGE}
        confirmLabel={OPEN_VIEW_ONLY}
        tone="accent"
        onConfirm={() => {
          const id = useLockedMission.getState().missionId;
          useLockedMission.getState().clear();
          if (id) openMission(id);
        }}
        secondaryLabel={MAKE_A_COPY}
        onSecondary={() => void copyLocked()}
        onCancel={() => useLockedMission.getState().clear()}
        error={copyError}
      />
    </View>
  );
}

const logRetryError = (error: unknown) => console.error('[sync] try again failed', error);
const logNoticeError = (error: unknown) => console.error('[sharing] dismiss failed', error);

/**
 * The missions on the list: the visible ones, and each refused one (under its refused copy's id) where it was, by its
 * original's times. A visible copy of a refused mission (the download hasn't taken it off yet) isn't listed twice.
 */
function withRefused(visible: MissionSummary[], refused: RefusedMission[]): MissionSummary[] {
  if (refused.length === 0) return visible;
  const hidden = new Set(refused.flatMap((r) => [r.rowId, r.missionId]));
  return [
    ...visible.filter((m) => !hidden.has(m.id)),
    ...refused.map((r) => ({ id: r.rowId, name: r.name, createdAt: r.createdAt, lastOpenedAt: r.lastOpenedAt, camera: null, snapshot: null })),
  ];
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

function EmptyState({ onCreate, onScan }: { onCreate: () => void; onScan?: () => void }) {
  return (
    <View className="flex-1 items-center justify-center gap-3 px-4 pb-8">
      <Text className="text-lg font-semibold text-text">No missions yet</Text>
      <Text className="text-center text-sm text-text-muted">
        A mission is a map for one operation or training day. Create one to start placing points.
      </Text>
      <Pressable accessibilityRole="button" onPress={onCreate} className="active:opacity-60 mt-2 rounded-xl bg-accent px-6 py-3">
        <Text className="font-bold text-on-accent">Create mission</Text>
      </Pressable>
      {onScan ? (
        <Pressable accessibilityRole="button" accessibilityLabel="Scan to join" onPress={onScan} className="active:opacity-60 rounded-xl border border-border px-6 py-3">
          <Text className="font-bold text-text">Scan to join</Text>
        </Pressable>
      ) : null}
    </View>
  );
}
