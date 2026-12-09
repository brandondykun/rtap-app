import { useFocusEffect, useIsFocused, useRouter } from 'expo-router';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { SectionList, Text, useWindowDimensions, View } from 'react-native';
import Animated, { useAnimatedStyle } from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { map, NEVER, of } from 'rxjs';

import { ConfirmDialog } from '@/components/ui/ConfirmDialog';
import { Backdrop } from '@/components/ui/PageChrome';
import { Toast } from '@/components/ui/Toast';
import { LoadingSpinner } from '@/components/ui/LoadingSpinner';
import { MissionsDevMenu } from '@/features/dev/MissionsDevMenu';
import { copyMission } from '@/features/sharing/copy-mission';
import {
  COPY_FAILED,
  LOCKED_MESSAGE,
  OPEN_VIEW_ONLY,
  lockedTitle,
  MAKE_A_COPY,
  NO_LOCAL_MISSIONS,
  type MissionKind,
  type MissionPlace,
} from '@/features/sharing/messages';
import { InvitesSection } from '@/features/sharing/InvitesSection';
import { useMissionIntent } from '@/features/sharing/mission-intent';
import { useStartSharing } from '@/features/sharing/use-start-sharing';
import { EmptyMissions } from '@/features/onboarding/EmptyMissions';
import { HOSTING_EMPTY, JOINED_EMPTY } from '@/features/onboarding/steps';
import { useInvites } from '@/features/sharing/use-invites';
import { watchCallsignNotes } from '@/features/sharing/callsign-notices';
import { dismissNotice, observeNotices, type Notice } from '@/features/sharing/notices';
import { MyRequests } from '@/features/sharing/MyRequests';
import { isViewOnly, observeMySharedMissions, type MissionShare } from '@/features/sharing/roles';
import { canStart } from '@/features/sharing/start-mission';
import { observeMissionRuns, runState, seatsAt, useNowAcross, type MissionRun } from '@/features/sharing/mission-run';
import { observeMissionMarks, observeRefusedMissions, type RefusedMission, type SyncMark } from '@/features/sync/repository';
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

import { useAccountFolded, useCollapseProgress } from './list/account-collapse';
import { EmptyGroupCard } from './list/EmptyGroupCard';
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
  // Each query below starts as null (not answered yet). The list draws only once every one has answered, so a card never
  // shows a stand-in first (a shared mission as only on this device, a stopped one as running, no counts) and then flips.
  const visible = useObservable<MissionSummary[] | null>(() => observeMissionSummaries(ctx.db), null, [ctx]);
  // Missions refused even restored: kept on this phone, hidden, and listed where they were until Try again succeeds.
  const refusedQ = useObservable<RefusedMission[] | null>(() => (ctx.synced ? observeRefusedMissions(ctx.db) : of(NO_REFUSED)), null, [ctx]);
  const refused = refusedQ ?? NO_REFUSED;
  // Shared missions this phone no longer has, and why, until dismissed. Departed missions themselves are left off the list.
  const notices = useObservable<Notice[]>(() => observeNotices(ctx.db), NO_NOTICES, [ctx]);
  const refusedById = useMemo(() => new Map(refused.map((r) => [r.rowId, r])), [refused]);
  const listed = useMemo(() => (visible === null || refusedQ === null ? null : withRefused(visible, refusedQ)), [visible, refusedQ]);
  const idsKey = listed === null ? null : listed.map((m) => m.id).join(',');
  const countsQ = useObservable<ReadonlyMap<string, CategoryCounts> | null>(
    () => (idsKey === null ? NEVER : observeCountsByMission(ctx.db, idsKey ? idsKey.split(',') : [])),
    null,
    [ctx, idsKey],
  );
  const counts = countsQ ?? NO_COUNT_MAP;
  const countsOf = (id: string) => counts.get(id) ?? NO_COUNTS;
  // Every mission's sync mark from one subscription (never one per card); none on a file that doesn't sync.
  const marksQ = useObservable<ReadonlyMap<string, SyncMark> | null>(
    // No marks is always the same NO_MARKS, so a file that doesn't sync never re-renders the list for them.
    () => observeMissionMarks(ctx.db, ctx.synced).pipe(map((m) => (m.size === 0 ? NO_MARKS : m))),
    null,
    [ctx],
  );
  const marks = marksQ ?? NO_MARKS;
  const user = useAccount((s) => s.user);
  const myPublicId = useAccount((s) => s.user?.public_id ?? null);
  // Every shared mission's role and member count, from one query: the shared mark on its card, and only the owner renames
  // or deletes; a member leaves.
  const sharesQ = useObservable<ReadonlyMap<string, MissionShare> | null>(() => observeMySharedMissions(ctx.db, myPublicId), null, [ctx, myPublicId]);
  const shares = sharesQ ?? NO_SHARES;
  // A member's shared mission that isn't running (its host stopped it) is view only: a tap asks first, Open (to look) or
  // Make a copy (to keep working on your own). Whether each runs comes through sync, so a host's Start or End shows at
  // once; one that stops on its own (unused for a day, or the host's plan ending) turns at that moment.
  const runsQ = useObservable<ReadonlyMap<string, MissionRun> | null>(() => observeMissionRuns(ctx.db), null, [ctx]);
  const runs = runsQ ?? NO_RUNS;
  // Every query answered: the list as it really is.
  const missions = listed !== null && countsQ !== null && marksQ !== null && sharesQ !== null && runsQ !== null ? listed : null;
  const sort = useSettings((s) => s.missionSort);
  const setSort = useSettings((s) => s.setMissionSort);
  const chosenFilter = useSettings((s) => s.missionFilter);
  const setFilter = useSettings((s) => s.setMissionFilter);
  const [search, setQuery] = useState<string | null>(null);
  // With no missions there is nothing to search: the account section and the empty state show, and the search ends, so it
  // doesn't reopen when the next mission is made (the last one deleted from its ⋯ sheet).
  if (missions !== null && missions.length === 0 && search !== null) setQuery(null);
  const query = missions !== null && missions.length === 0 ? null : search;
  const [now, setNow] = useState(Date.now);
  useFocusEffect(
    useCallback(() => {
      setNow(Date.now());
    }, []),
  );

  // Moves on by itself when a run stops or an Op Pass's seats end.
  const runsNow = useNowAcross([...runs.values()].flatMap((r) => [r.runsUntil, r.passUntil ?? null]));
  const isLocked = (missionId: string) => {
    const role = shares.get(missionId)?.role ?? 'local';
    return isViewOnly(role, runState(runs.get(missionId) ?? NOT_STARTED_RUN, runsNow) === 'running');
  };
  const lockedId = useLockedMission((s) => s.missionId);
  // Invites and join requests: fetched when Missions opens (the root fetches at launch and on foreground), every 15 s while
  // it is on screen, and on pull-down.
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
  // Signed out, joining first says an account is needed (a sheet), with Sign in.
  // Scan or type the code (signed out, the sheet says joining needs an account).
  const openJoin = () => router.push('/missions/join');
  const openSignIn = () => router.push({ pathname: '/account/sign-in', params: { from: 'menu' } });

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

  // A card's ⋯ (or long press): its sheet, with what can be done with it (Start sharing, Team, Rename, Delete or Leave).
  // With its name, so the sheet's title is right from its first frame.
  const openMenu = (m: MissionSummary) => router.push({ pathname: '/missions/actions/[missionId]', params: { missionId: m.id, name: m.name } });

  const all = missions ?? [];
  // A request to join waiting shows under Joined, so the list (not the empty screen) shows once one is sent.
  const noMissions = missions !== null && missions.length === 0 && requests.length === 0;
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
  // Three groups: Hosting (yours, started at least once), Joined (someone else's, or one being left) and Personal (only
  // here, refused and kept here, or yours synced to the cloud and never started). All lists the groups that have
  // missions, then an empty Hosting and Joined last, each with a dashed card saying how to get a mission into it; a
  // group's own filter shows it even when empty, the same way.
  const kindOf = (m: MissionSummary): MissionKind => {
    if (refusedById.has(m.id)) return 'local';
    const share = shares.get(m.id);
    const role = share?.role;
    // The user's own mission, departing too (taken off the server, until its copy replaces it): their group, not Joined.
    if (role === 'owner' || (role === 'departing' && share?.isOwner)) return share?.syncOnly ? 'local' : 'hosting';
    return role === 'member' || role === 'departing' ? 'joined' : 'local';
  };
  const byKind: Record<MissionKind, MissionSummary[]> = { hosting: [], joined: [], local: [] };
  for (const m of all) byKind[kindOf(m)].push(m);
  const kindsHeld = KINDS.filter((k) => byKind[k].length > 0);
  const filter = chosenFilter;
  const emptyToShow = query === null ? EMPTY_PROMPTED.filter((k) => byKind[k].length === 0) : [];
  const sections = (filter === 'all' ? [...kindsHeld, ...emptyToShow] : [filter])
    .map((kind) => ({ kind, data: sortMissions(filterMissions(byKind[kind], query ?? ''), sort) }))
    // Searching, a group with no match goes; a chosen group, or an empty Hosting or Joined, stays to say how to fill it.
    .filter((section) => section.data.length > 0 || (query === null && (filter !== 'all' || emptyToShow.includes(section.kind))));
  const cardShare = (m: MissionSummary, kind: MissionKind): CardShare | null => {
    const share = shares.get(m.id);
    if (kind === 'local' || !share) return null;
    const run = runs.get(m.id) ?? NOT_STARTED_RUN;
    const state = runState(run, runsNow);
    return {
      host: share.role === 'owner' || share.isOwner ? null : share.host || null,
      members: share.members,
      seats: seatsAt(run, runsNow),
      run: state,
      at: state === 'running' ? run.startedAt : state === 'ended' ? run.endedAt : state === 'stopped' ? run.runsUntil : null,
      passRanOut: state === 'stopped' && run.passUntil != null && run.passUntil === run.runsUntil,
    };
  };
  const placeOf = (m: MissionSummary): MissionPlace => {
    const share = shares.get(m.id);
    return share?.role === 'owner' || (share?.role === 'departing' && share.isOwner) ? 'synced' : 'device';
  };
  const cardProps = (m: MissionSummary, kind: MissionKind) => {
    return {
      mission: m,
      counts: countsOf(m.id),
      mark: marks.get(m.id) ?? null,
      kind,
      share: cardShare(m, kind),
      // Personal: on the server (yours, synced) or only here. Read with the roles, so it's right from the first frame.
      place: kind === 'local' ? placeOf(m) : null,
      now,
      lastOpened: m.id === lastOpenedId,
      onOpen: isLocked(m.id) ? () => askLocked(m.id) : () => openMission(m.id),
      onMenu: () => openMenu(m),
    };
  };

  // An empty Hosting group says the one next step to host: sign in, then a plan or an Op Pass (See plans, which starts
  // sharing the latest mission on this device once bought), then Start sharing it; with none of your own, make one first.
  const startSharing = useStartSharing();
  const startFor = (m: MissionSummary) => {
    const run = runs.get(m.id) ?? NOT_STARTED_RUN;
    void startSharing.start(m.id, { name: m.name, players: shares.get(m.id)?.members ?? 1, seats: seatsAt(run, runsNow) });
  };
  const createStaying = () => router.push({ pathname: '/missions/new', params: { stay: '1' } });
  const toShare = sortMissions(byKind.local.filter((m) => !refusedById.has(m.id)), 'recent')[0] ?? null;
  const hostStep = !user
    ? { text: HOSTING_EMPTY.signIn.text, action: HOSTING_EMPTY.signIn.action, onPress: openSignIn }
    : !canStart(user, toShare?.id ?? '', now)
      ? {
          text: HOSTING_EMPTY.plan.text,
          action: HOSTING_EMPTY.plan.action,
          onPress: () => router.push(toShare ? { pathname: '/plans', params: { start: toShare.id } } : '/plans'),
        }
      : toShare
        ? { text: HOSTING_EMPTY.start.text(toShare.name), action: HOSTING_EMPTY.start.action, onPress: () => startFor(toShare) }
        : { text: HOSTING_EMPTY.create.text, action: HOSTING_EMPTY.create.action, onPress: createStaying };
  const emptyGroup = (kind: MissionKind) =>
    kind === 'hosting' ? (
      <EmptyGroupCard testID="missions-empty-hosting" icon="access-point" title={HOSTING_EMPTY.title} {...hostStep} />
    ) : kind === 'joined' ? (
      <EmptyGroupCard testID="missions-empty-joined" icon="account-multiple-plus-outline" title={JOINED_EMPTY.title} text={JOINED_EMPTY.text} action={JOINED_EMPTY.action} onPress={openJoin} />
    ) : (
      <Text testID="missions-section-empty" className="py-6 text-center text-base text-text-muted">
        {NO_LOCAL_MISSIONS}
      </Text>
    );

  // Start sharing asked on a mission's ⋯ sheet, or by Plans after buying to start sharing: done here once Missions is
  // on top again.
  const intent = useMissionIntent((st) => st.intent);
  const latest = useRef({ all, startFor });
  useEffect(() => {
    latest.current = { all, startFor };
  });
  useEffect(() => {
    if (!focused || !intent || missions === null) return;
    const m = latest.current.all.find((x) => x.id === intent.missionId);
    if (!m || !useMissionIntent.getState().take(intent.id)) return;
    latest.current.startFor(m);
  }, [focused, intent, missions]);

  const header = (
    <MissionsHeader
      showControls={all.length > 0}
      query={query}
      onQuery={setQuery}
      onNew={openCreate}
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
        // The side padding is inside the scroll, so its scroll bar runs at the screen's edge, clear of the cards.
        <EmptyMissions
          header={noticeCards}
          contentStyle={sidePadding}
          onCreate={createStaying}
          onJoin={openJoin}
          onHelp={() => router.push('/help')}
        />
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
            // Still reading the missions (and what each is): a spinner, after a moment.
            missions === null ? (
              <LoadingSpinner testID="missions-loading" label="Loading missions" />
            ) : query?.trim() ? (
              <Text className="py-8 text-center text-base text-text-muted">{`No missions match “${query.trim()}”`}</Text>
            ) : null
          }
          renderSectionHeader={({ section }) => (
            <MissionsSectionHeader
              kind={section.kind}
              count={byKind[section.kind].length}
              // With missions joined or asked for, + Join on the heading; with neither, the group's dashed card says it instead.
              action={section.kind === 'joined' && (byKind.joined.length > 0 || requests.length > 0) && query === null ? { label: JOINED_EMPTY.action, onPress: openJoin } : undefined}
            />
          )}
          renderSectionFooter={({ section }) => {
            if (query !== null) return null;
            // Joined ends with the user's own requests to join: where each mission lands once approved.
            if (section.kind === 'joined' && requests.length > 0) return <MyRequests />;
            return section.data.length === 0 ? emptyGroup(section.kind) : null;
          }}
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
/** The groups All still shows when empty (last), each with its dashed card: how to host one, how to join one. */
const EMPTY_PROMPTED: readonly MissionKind[] = ['hosting', 'joined'];

/** None started. The same map every time, so an empty answer never re-renders the list. */
const NO_RUNS: ReadonlyMap<string, MissionRun> = new Map();
const NOT_STARTED_RUN: MissionRun = { startedAt: null, endedAt: null, runsUntil: null, locationStoppedAt: null };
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
