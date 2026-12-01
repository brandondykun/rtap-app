import { useFocusEffect, useIsFocused, useRouter } from 'expo-router';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { SectionList, Text, useWindowDimensions, View } from 'react-native';
import type { SwipeableMethods } from 'react-native-gesture-handler/ReanimatedSwipeable';
import Animated, { useAnimatedStyle } from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { map, of } from 'rxjs';

import { ConfirmDialog } from '@/components/ui/ConfirmDialog';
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
  END_CONFIRM,
  MAKE_A_COPY,
  noMissionsOfKind,
  sharingMessage,
  type MissionKind,
} from '@/features/sharing/messages';
import { InvitesSection } from '@/features/sharing/InvitesSection';
import { useMissionIntent } from '@/features/sharing/mission-intent';
import { useSharingAnswers } from '@/features/sharing/sharing-answers';
import { endMission } from '@/features/sharing/start-mission';
import { useStartSharing } from '@/features/sharing/use-start-sharing';
import { EmptyMissions } from '@/features/onboarding/EmptyMissions';
import { GetStartedCard } from '@/features/onboarding/GetStartedCard';
import { openScanner } from '@/features/sharing/open-scanner';
import { useInvites } from '@/features/sharing/use-invites';
import { watchCallsignNotes } from '@/features/sharing/callsign-notices';
import { dismissNotice, observeNotices, type Notice } from '@/features/sharing/notices';
import { isViewOnly, missionActions, observeMySharedMissions, type MissionShare } from '@/features/sharing/roles';
import { observeMissionRuns, runState, seatsAt, useNowAcross, type MissionRun } from '@/features/sharing/mission-run';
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
import { MissionCard, RefusedMissionCard, type CardShare } from './list/MissionCard';
import { NoticeCard } from './list/NoticeCard';
import { columnWidth, MissionsAccountColumn } from './list/MissionsAccountColumn';
import { MissionsAccountPanel } from './list/MissionsAccountPanel';
import { MissionsFilterRow, MissionsHeader, MissionsSectionHeader } from './list/MissionsHeader';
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
  // Make a copy (to keep working on your own). Whether each runs comes through sync, so a host's Start or End shows at
  // once; one that stops on its own (unused for a day, or the host's plan ending) turns at that moment.
  const runs = useObservable(() => observeMissionRuns(ctx.db), NO_RUNS, [ctx]);
  // Moves on by itself when a run stops or an Op Pass's seats end.
  const runsNow = useNowAcross([...runs.values()].flatMap((r) => [r.runsUntil, r.passUntil ?? null]));
  const isLocked = (missionId: string) => {
    const role = shares.get(missionId)?.role ?? 'local';
    return isViewOnly(role, runState(runs.get(missionId) ?? NOT_STARTED_RUN, runsNow) === 'running');
  };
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
    void refreshInvites().finally(() => setRefreshing(false));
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
  const openMenu = (missionId: string) => {
    openRow.current?.close();
    router.push({ pathname: '/missions/actions/[missionId]', params: { missionId } });
  };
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
  const lastOpenedId = pinnedMission(all.filter((m) => !refusedById.has(m.id)))?.id ?? null;
  const lockedMission = lockedId !== null && isLocked(lockedId) ? (all.find((m) => m.id === lockedId) ?? null) : null;
  // Three groups: Hosting (yours, shared), Joined (someone else's, or one being left) and On this device (only here, or
  // refused and kept here). All lists the groups that have missions; a group's own filter shows it even when empty, with
  // what the group is and how to get a mission into it.
  const kindOf = (m: MissionSummary): MissionKind => {
    if (refusedById.has(m.id)) return 'local';
    const role = shares.get(m.id)?.role;
    return role === 'owner' ? 'hosting' : role === 'member' || role === 'departing' ? 'joined' : 'local';
  };
  const byKind: Record<MissionKind, MissionSummary[]> = { hosting: [], joined: [], local: [] };
  for (const m of all) byKind[kindOf(m)].push(m);
  const kindsHeld = KINDS.filter((k) => byKind[k].length > 0);
  const filter = chosenFilter;
  const sections = (filter === 'all' ? kindsHeld : [filter])
    .map((kind) => ({ kind, data: sortMissions(filterMissions(byKind[kind], query ?? ''), sort) }))
    // Searching, a group with no match goes; a chosen group stays, to say it's empty.
    .filter((section) => section.data.length > 0 || (filter !== 'all' && query === null));
  const cardShare = (m: MissionSummary, kind: MissionKind): CardShare | null => {
    const share = shares.get(m.id);
    if (kind === 'local' || !share) return null;
    const run = runs.get(m.id) ?? NOT_STARTED_RUN;
    const state = runState(run, runsNow);
    return {
      host: share.role === 'owner' ? null : share.host || null,
      members: share.members,
      seats: seatsAt(run, runsNow),
      run: state,
      at: state === 'running' ? run.startedAt : state === 'ended' ? run.endedAt : state === 'stopped' ? run.runsUntil : null,
      passRanOut: state === 'stopped' && run.passUntil != null && run.passUntil === run.runsUntil,
    };
  };
  const cardProps = (m: MissionSummary, kind: MissionKind) => {
    const share = shares.get(m.id);
    const actions = missionActions(share?.role ?? 'local');
    return {
      mission: m,
      counts: countsOf(m.id),
      mark: marks.get(m.id) ?? null,
      kind,
      share: cardShare(m, kind),
      now,
      lastOpened: m.id === lastOpenedId,
      onOpen: isLocked(m.id) ? () => askLocked(m.id) : () => openMission(m.id),
      onRename: actions.rename ? () => openRename(m.id) : undefined,
      onDelete: actions.remove === 'delete' ? () => askDelete(m, countsOf(m.id)) : undefined,
      onLeave: actions.remove === 'leave' ? () => askLeave(m) : undefined,
      onOpenActions: rowOpened,
      onMenu: () => openMenu(m.id),
    };
  };

  // Get started, until a host's first mission is shared with a team (or it's closed): a mission made, sharing started,
  // someone joined, and a button for the next step. Only for someone with missions of their own.
  const startSharing = useStartSharing();
  const getStartedDismissed = useSettings((st) => st.getStartedDismissed);
  const started = byKind.hosting.filter((m) => (runs.get(m.id)?.startedAt ?? null) !== null);
  const steps = [all.length > 0, started.length > 0, byKind.hosting.some((m) => (shares.get(m.id)?.members ?? 0) > 1)];
  const toStart = sortMissions([...byKind.local.filter((m) => !refusedById.has(m.id)), ...byKind.hosting.filter((m) => !started.includes(m))], 'recent')[0] ?? null;
  const toInvite = sortMissions(started, 'recent')[0] ?? null;
  const startFor = (m: MissionSummary) => {
    const run = runs.get(m.id) ?? NOT_STARTED_RUN;
    void startSharing.start(m.id, { name: m.name, players: shares.get(m.id)?.members ?? 1, seats: seatsAt(run, runsNow) });
  };
  const nextStep =
    !steps[1] && toStart
      ? { label: `Start sharing ${toStart.name}`, onPress: () => startFor(toStart) }
      : steps[1] && !steps[2] && toInvite
        ? { label: `Show ${toInvite.name}'s code`, onPress: () => router.push({ pathname: '/team/code/[missionId]', params: { missionId: toInvite.id } }) }
        : null;
  const showGetStarted = !getStartedDismissed && !steps.every(Boolean) && byKind.local.length + byKind.hosting.length > 0;

  // Asked on a mission's ⋯ sheet (or by Plans, after buying to start sharing): done here once Missions is on top again.
  const intent = useMissionIntent((st) => st.intent);
  const [stopping, setStopping] = useState<{ id: string; name: string } | null>(null);
  const [stopError, setStopError] = useState<string | null>(null);
  const askStop = (m: MissionSummary) => {
    setStopError(null);
    setStopping({ id: m.id, name: m.name });
  };
  const latest = useRef({ all, startFor, askDelete, askLeave, askStop, countsOf });
  useEffect(() => {
    latest.current = { all, startFor, askDelete, askLeave, askStop, countsOf };
  });
  useEffect(() => {
    if (!focused || !intent || missions === null) return;
    const m = latest.current.all.find((x) => x.id === intent.missionId);
    if (!m || !useMissionIntent.getState().take(intent.id)) return;
    if (intent.action === 'start') latest.current.startFor(m);
    else if (intent.action === 'delete') latest.current.askDelete(m, latest.current.countsOf(m.id));
    else if (intent.action === 'leave') latest.current.askLeave(m);
    else latest.current.askStop(m);
  }, [focused, intent, missions]);
  const confirmStop = async () => {
    if (!stopping) return;
    const r = await endMission(stopping.id).catch(() => null);
    if (r?.ok) {
      useSharingAnswers.getState().publish(stopping.id, r.value);
      notifySuccess();
      setStopping(null);
    } else setStopError(sharingMessage(r?.error ?? { code: 'unknown', message: '' }, 'end'));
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
          <EmptyMissions onCreate={openCreate} onScan={openScan} onSignIn={() => router.push({ pathname: '/account/sign-in', params: { from: 'menu' } })} />
        </View>
      ) : (
        <SectionList
          testID="missions-scroll"
          sections={missions === null ? [] : sections}
          keyExtractor={(m) => m.id}
          stickySectionHeadersEnabled={false}
          // Group headings and footers count toward the first batch: enough for a typical list in one go.
          initialNumToRender={24}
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
                {query === null && showGetStarted ? (
                  <GetStartedCard done={steps} next={nextStep} onDismiss={() => useSettings.getState().setGetStartedDismissed(true)} />
                ) : null}
                {/* Stays while searching: a search looks within the chosen group. */}
                <MissionsFilterRow
                  counts={{ all: all.length, hosting: byKind.hosting.length, joined: byKind.joined.length, local: byKind.local.length }}
                  filter={filter}
                  onFilter={setFilter}
                  sort={sort}
                  onSort={setSort}
                />
              </>
            )
          }
          ListEmptyComponent={
            query?.trim() ? <Text className="py-8 text-center text-base text-text-muted">{`No missions match “${query.trim()}”`}</Text> : null
          }
          renderSectionHeader={({ section }) => <MissionsSectionHeader kind={section.kind} count={byKind[section.kind].length} />}
          renderSectionFooter={({ section }) =>
            section.data.length === 0 && query === null ? (
              <Text testID="missions-section-empty" className="py-6 text-center text-base text-text-muted">
                {noMissionsOfKind(section.kind)}
              </Text>
            ) : null
          }
          // The swipe hint only under missions to swipe.
          ListFooterComponent={missions === null || sections.every((section) => section.data.length === 0) ? null : <SwipeHint />}
          // In landscape the side padding is inside the list, so its scrollbar runs in the right gutter, clear of the cards.
          contentContainerStyle={{ ...sidePadding, paddingBottom: insets.bottom + 16, gap: 10 }}
          renderItem={({ item, section }) => {
            const r = refusedById.get(item.id);
            return r ? (
              <RefusedMissionCard missionId={r.missionId} name={r.name} counts={r.counts} onTryAgain={() => void retryRestore(ctx.db, r.rowId).catch(logRetryError)} />
            ) : (
              <MissionCard {...cardProps(item, section.kind)} />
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
        visible={stopping !== null}
        title={END_CONFIRM.title}
        message={END_CONFIRM.message}
        confirmLabel={END_CONFIRM.confirm}
        tone="danger"
        onConfirm={() => void confirmStop()}
        onCancel={() => setStopping(null)}
        error={stopError}
      />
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

/** The groups, in the list's order. */
const KINDS: readonly MissionKind[] = ['hosting', 'joined', 'local'];

/** None started. The same map every time, so an empty answer never re-renders the list. */
const NO_RUNS: ReadonlyMap<string, MissionRun> = new Map();
const NOT_STARTED_RUN: MissionRun = { startedAt: null, endedAt: null, runsUntil: null };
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
      <Text className="text-sm text-text-muted">Tap ⋯ on a mission to share, rename or delete it</Text>
    </View>
  );
}
