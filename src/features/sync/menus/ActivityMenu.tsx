import { FlashList } from '@shopify/flash-list';
import { memo, useCallback, useEffect, useState } from 'react';
import { ActivityIndicator, Pressable, Text, View } from 'react-native';
import { from, map, NEVER, switchMap } from 'rxjs';

import { MenuButton } from '@/components/menu/MenuButton';
import { MenuHeader, type MenuHeaderAction, type MenuHeaderStatus } from '@/components/menu/MenuHeader';
import { usePanelReady } from '@/components/menu/panel-header-slot';
import { usePanelListProps, type PanelListProps } from '@/components/menu/panel-list';
import { Icon, type IconName } from '@/components/ui/Icon';
import { LoadingSpinner } from '@/components/ui/LoadingSpinner';
import { pruneDeviceLog } from '@/features/history/device-log';
import { lastSyncedAt, observeHistory, type History } from '@/features/history/repository';
import { readActivitySeen } from '@/features/history/seen';
import { HISTORY_PAGE, rowTime, shortDateTime, withDays, type HistoryListItem, type HistoryRow, type Segment } from '@/features/history/rows';
import { ITEM_COPY, openItemMenu } from '@/features/map-items/menus/item-menus';
import { defineMenu, type MenuComponentProps } from '@/features/menus/define-menu';
import { initials } from '@/features/missions/format';
import type { ItemCategory } from '@/features/symbology/categories';
import type { Affiliation } from '@/features/symbology/presets';
import { observeMissionAccess } from '@/features/sharing/roles';
import { useObservable } from '@/hooks/use-observable';
import { useCommandContext } from '@/lib/db/command-context-provider';
import { Tables } from '@/lib/db/schema';
import { problemMessage, type ProblemMessage } from '@/lib/sync/problem-messages';
import { retryRestore } from '@/lib/sync/first-copy';
import { dismissProblem, RESTORE_REFUSED } from '@/lib/sync/problems';
import { useAccount } from '@/stores/account';
import { useMenu } from '@/stores/menu';
import { openAccount, usePhoneAccounts } from '@/stores/phone-accounts';
import { useProfile } from '@/stores/profile';
import { useSyncConnection } from '@/stores/sync-connection';
import { useTheme } from '@/theme/ThemeProvider';

import { problemNames } from '../problem-toast';
import { observeMissionActivity, observeMissionShared, type ActivityRow, type DeletedKind } from '../repository';
import { shouldSync, syncLimits, type SyncState } from '../sync-controller';
import { SyncMarkLabel } from '../ui/SyncMarkLabel';

export type FixingRow = ActivityRow & { message: ProblemMessage };
type Activity = { loaded: boolean; fixing: FixingRow[]; waiting: ActivityRow[] };

const NOT_LOADED: Activity = { loaded: false, fixing: [], waiting: [] };

/** The mission's history read up to `limit` rows, with which of its items are still on the phone (only those rows open). */
type Recent = History & { loaded: boolean; limit: number; present: ReadonlySet<string> };

const NO_HISTORY: Recent = { loaded: false, limit: 0, rows: [], more: false, missionOlderThanWindow: false, present: new Set() };

/** How often the rows' times ("2 min ago") are worked out again. */
const CLOCK_TICK_MS = 60_000;

const EXISTING_ITEMS_SQL = `SELECT id FROM ${Tables.mapItems} WHERE id IN (SELECT value FROM json_each(?))`;

/** The toolbar's icon for each item kind (as on the Layers tabs); an overlay's and a mission's own. */
const ROW_ICONS: Record<ActivityRow['category'], IconName> = {
  unit: 'rhombus-outline',
  point: 'map-marker-outline',
  line: 'vector-polyline',
  polygon: 'pentagon-outline',
  overlay: 'layers-triple-outline',
  mission: 'map-outline',
};

/** A history row's icons: an item whose kind no source knows (a queued delete) gets a neutral shape. */
const HISTORY_ICONS: Record<HistoryRow['category'], IconName> = { ...ROW_ICONS, item: 'shape-outline', member: 'account-group-outline' };

/** A unit's badge takes its affiliation's color, as on the map. */
const AFFILIATION_COLORS: Record<Affiliation, 'friendly' | 'hostile' | 'neutral' | 'unknown'> = { friend: 'friendly', hostile: 'hostile', neutral: 'neutral', unknown: 'unknown' };

const DELETED_TITLES: Record<DeletedKind, string> = { item: 'Deleted item', overlay: 'Deleted overlay', link: 'Removed from an overlay' };

/** Why changes wait, which says what the line under the header tells: see `waitingLine`. */
export type WaitingReason = 'uploading' | 'offline' | 'stopped';

/** What the line under the header says: why changes wait, on a line of its own in color when it's a state, then when they upload. */
export type WaitingLine = { lead: string | null; text: string };

/**
 * The line under the header while changes wait, saying when they'll upload. Empty when none waits, and while they're
 * uploading (a second or two): a line popping in and out would shift the list, so their marks pulse instead.
 */
/**
 * Why a mission doesn't sync, which says what its note tells: signed out, signed in before confirming the email, a
 * personal mission (on this device until it's shared), or another account's missions open.
 */
export type LocalReason = 'signed-out' | 'unconfirmed' | 'personal' | 'other-account';

/** Why the open mission doesn't sync, from the account's state (see `LocalReason`). */
export function localReason(s: SyncState): LocalReason {
  if (!s.user) return 'signed-out';
  if (shouldSync(s)) return 'personal';
  if (!s.user.email_confirmed) return 'unconfirmed';
  return 'other-account';
}

/** The note on a mission that doesn't sync: that it stays on this device, and what would share it. */
export function localNote(reason: LocalReason, fixing: number): string {
  switch (reason) {
    case 'signed-out':
      return 'This mission stays on this device. Sign in, then Start sharing to bring your team in.';
    case 'unconfirmed':
      return 'This mission stays on this device. Confirm your email, then Start sharing to bring your team in.';
    case 'personal':
      return fixing > 0
        ? 'Fix the problems above, then Start sharing. Until then, it stays on this device.'
        : 'This mission stays on this device. Start sharing to bring your team in.';
    case 'other-account':
      return "This mission is in another account's missions on this device, so it stays here. Sign in to that account to share it.";
  }
}

export function waitingLine(count: number, reason: WaitingReason): WaitingLine | null {
  if (count <= 0 || reason === 'uploading') return null;
  const changes = `${count} change${count === 1 ? '' : 's'}`;
  if (reason === 'stopped') return { lead: null, text: `${changes} will upload when you sign back in.` };
  return { lead: 'Not connected.', text: `${changes} will upload when you're back online.` };
}

const isItem = (category: ActivityRow['category']): category is ItemCategory => category !== 'overlay' && category !== 'mission';

function rowTitle(row: ActivityRow): string {
  if (row.deleted) return DELETED_TITLES[row.deleted];
  if (row.name) return row.name;
  return isItem(row.category) ? ITEM_COPY[row.category].title : row.category === 'overlay' ? 'Overlay' : 'Mission';
}

/**
 * The open mission's sync activity: what the server refused (or a pre-check found it would), each with what happened
 * and how to fix it, then a count of the changes still waiting to upload, then the mission's recent changes (who changed what,
 * when), loading more as the list nears its end. Tapping an item opens it over Activity, whose Back returns here. A
 * refused or set-aside change can be dismissed (forgotten), except one that keeps the only copy of its rows (a restored
 * copy refused again). A file that doesn't sync lists only its problems (its pre-check's, fixed by editing) and its own
 * device's changes. A file that syncs while its account doesn't says where the team's changes stop.
 */
export function ActivityMenu({ missionId }: MenuComponentProps<'activity'>) {
  const ctx = useCommandContext();
  const back = useMenu((s) => s.back);
  const close = useMenu((s) => s.closeMenu);
  const drilled = useMenu((s) => s.stack.length > 1);
  const panelListProps = usePanelListProps<HistoryListItem>();
  // A personal mission of a synced file syncs with no one: it reads as one of a file that doesn't sync.
  // null: not read yet (the panel waits, rather than guessing and redrawing).
  const sharedQ = useObservable<boolean | null>(() => observeMissionShared(ctx.db, missionId, ctx.synced), null, [ctx, missionId]);
  const shared = sharedQ ?? false;
  const activity = useObservable<Activity>(
    () =>
      (sharedQ === null ? NEVER : observeMissionActivity(ctx.db, missionId, sharedQ)).pipe(
        // The newest activity only: a slower name lookup for an older one is dropped.
        switchMap((a) =>
          from(Promise.all(a.fixing.map(async (row) => ({ ...row, message: problemMessage(row.problem!, await problemNames(ctx.db, row.problem!, syncLimits())) })))).pipe(
            map((fixing): Activity => ({ loaded: true, fixing, waiting: a.waiting })),
          ),
        ),
      ),
    NOT_LOADED,
    [ctx, missionId, sharedQ],
  );

  // The open account's own changes read "You", signed in or not.
  const selfPublicId = usePhoneAccounts((s) => openAccount(s)?.publicId ?? null);
  const user = useAccount((s) => s.user);
  const phoneAccount = usePhoneAccounts((s) => openAccount(s));
  const connected = useSyncConnection((s) => s.connected);
  // Your callsign in this mission (the phone's when it doesn't sync, or you're not a member): the initials on your own rows.
  const phoneCallsign = useProfile((s) => s.callsign) ?? '';
  const missionCallsign = useObservable<string | null>(
    () =>
      observeMissionAccess(ctx.db, missionId, selfPublicId).pipe(
        map((a) => (selfPublicId === null ? '' : (a.members.find((m) => m.publicId === selfPublicId)?.callsign ?? ''))),
      ),
    null,
    [ctx, missionId, selfPublicId],
  );
  const selfInitials = initials(missionCallsign || phoneCallsign);
  // The times shown move on every minute; the history's window moves on when more is loaded.
  const [clock, setClock] = useState(() => Date.now());
  const [page, setPage] = useState(() => ({ limit: HISTORY_PAGE, now: Date.now() }));
  useEffect(() => {
    const timer = setInterval(() => setClock(Date.now()), CLOCK_TICK_MS);
    return () => clearInterval(timer);
  }, []);
  // Once per opening, before the history is first read: pruned after, it would redraw the list while the panel opens.
  const [pruned] = useState(() => pruneDeviceLog(ctx.db, Date.now()).catch((error: unknown) => console.error('[history] prune failed', error)));
  const recent = useObservable<Recent>(
    () =>
      from(pruned).pipe(
        switchMap(() => observeHistory(ctx.db, missionId, { limit: page.limit, selfPublicId, now: page.now })),
        // Which of its items are still on the phone: a deleted one's rows have nothing to open.
        switchMap((h) => {
          const ids = [...new Set(h.rows.filter((r) => r.subject === 'map_item').map((r) => r.subjectId))];
          return ctx.db
            .watch<{ id: string }>(EXISTING_ITEMS_SQL, [JSON.stringify(ids)], [Tables.mapItems])
            .pipe(map((rows): Recent => ({ ...h, loaded: true, limit: page.limit, present: new Set(rows.map((r) => r.id)) })));
        }),
      ),
    NO_HISTORY,
    [ctx, missionId, page, selfPublicId],
  );
  // One page at a time: nothing more until the page asked for has loaded.
  const loadMore = useCallback(() => {
    if (recent.more && recent.limit === page.limit) setPage((p) => ({ limit: p.limit + HISTORY_PAGE, now: Date.now() }));
  }, [recent.more, recent.limit, page.limit]);

  // What had been seen when Activity opened: the rows past it are new. Read once, so their marks stay while it's open
  // (the map records everything as seen when it closes).
  // undefined: not read yet; null: nothing to compare (none are new).
  const [seen, setSeen] = useState<number | null | undefined>(undefined);
  useEffect(() => {
    if (!shared) return;
    let live = true;
    readActivitySeen(ctx.db, missionId)
      .then((n) => live && setSeen(n))
      .catch((error: unknown) => {
        console.error('[history] seen marker read failed', error);
        if (live) setSeen(null);
      });
    return () => {
      live = false;
    };
  }, [ctx, missionId, shared]);

  // A file that syncs, while its account doesn't: its team's changes stop where its last sync left them.
  const notSyncing = shared && !shouldSync({ user, openAccount: phoneAccount, now: clock });
  const [stoppedAt, setStoppedAt] = useState<{ at: number | null } | null>(null);
  useEffect(() => {
    if (!notSyncing) return;
    let live = true;
    lastSyncedAt(ctx.db)
      .then((at) => live && setStoppedAt({ at }))
      .catch((error: unknown) => {
        console.error('[history] last sync time failed', error);
        if (live) setStoppedAt({ at: null });
      });
    return () => {
      live = false;
    };
  }, [ctx, notSyncing]);

  // The panel opens once the first page of changes and the status are loaded and drawn (`holdUntilReady`): built while
  // it moves, the rows would drop its frames.
  // Everything a row shows known too (your initials, which rows are new), so nothing on it changes once it's drawn.
  const ready = recent.loaded && activity.loaded && missionCallsign !== null && (!shared || seen !== undefined);
  usePanelReady(ready);

  const reason: WaitingReason = notSyncing ? 'stopped' : connected ? 'uploading' : 'offline';
  const why = localReason({ user, openAccount: phoneAccount, now: clock });
  // Held closed until ready; if that runs long, it opens on a spinner.
  if (!ready) return <LoadingSpinner testID="activity-loading" label="Loading activity" />;
  return (
    <ActivityView
      leading={drilled ? { label: 'Back', icon: 'chevron-left', iconOnly: true, onPress: back } : { label: 'Close', icon: 'close', iconOnly: true, onPress: close }}
      status={activityStatus({ loaded: activity.loaded, fixing: activity.fixing.length, waiting: activity.waiting.length, synced: shared, notSyncing })}
      localNote={shared ? null : localNote(why, activity.fixing.length)}
      fixing={activity.fixing}
      onDismiss={shared ? (row) => void dismissProblem(ctx.db, row.itemId).catch(logError) : null}
      onTryAgain={(row) => void retryRestore(ctx.db, row.itemId).catch(logError)}
      waitingLine={waitingLine(activity.waiting.length, reason)}
      uploading={reason === 'uploading'}
      stoppedNote={notSyncing && stoppedAt ? stoppedNote(stoppedAt.at) : null}
      history={recent}
      seen={seen ?? null}
      clock={clock}
      selfInitials={selfInitials}
      onEndReached={loadMore}
      listProps={panelListProps}
    />
  );
}

/** Where a file that stopped syncing has its team's changes up to, and how to catch up. */
export function stoppedNote(at: number | null): string {
  return at !== null
    ? `Your team's changes stop at ${shortDateTime(at)}, when syncing stopped. Sign back in to catch up.`
    : "Your team's changes stop when syncing stopped. Sign back in to catch up.";
}

/** The sync state, top right: what needs fixing beats what waits; a file that syncs is green once both are clear. */
export function activityStatus(a: { loaded: boolean; fixing: number; waiting: number; synced: boolean; notSyncing: boolean }): MenuHeaderStatus | undefined {
  if (!a.loaded) return undefined;
  if (a.fixing > 0) return { icon: 'alert-circle-outline', label: 'Needs fixing', tone: 'danger' };
  if (a.waiting > 0) return { icon: 'cloud-upload-outline', label: 'Waiting to upload', tone: 'accent' };
  if (!a.synced) return { icon: 'cloud-off-outline', label: 'Not shared', tone: 'muted' };
  if (a.notSyncing) return { icon: 'cloud-off-outline', label: 'Syncing stopped', tone: 'muted' };
  return { icon: 'cloud-check-outline', label: 'Everything is synced', tone: 'success' };
}

/** Opens an item over Activity (Back returns to it). */
export type OpenItem = (id: string, category: ItemCategory) => void;

const openOverActivity: OpenItem = (id, category) => openItemMenu(id, category, { drill: true });

export type ActivityViewProps = {
  leading: MenuHeaderAction;
  /** What tapping an item's row does: ActivityMenu opens it; the development preview, whose items don't exist, doesn't. */
  openItem?: OpenItem;
  status: MenuHeaderStatus | undefined;
  /** A file that doesn't sync: that its mission stays on this device, and what would sync it (see `localNote`). */
  localNote: string | null;
  fixing: FixingRow[];
  /** Forgets a problem; null when none can be (a file that doesn't sync). A row that `protects` never can. */
  onDismiss: ((row: FixingRow) => void) | null;
  /** Puts a row refused even restored back from the hidden originals and uploads it again (`retryRestore`): Try again. */
  onTryAgain: (row: FixingRow) => void;
  /** How much waits to upload (see `waitingLine`); the changes themselves are marked in Recent changes. */
  waitingLine: WaitingLine | null;
  /** Changes are uploading right now: their Waiting to upload marks pulse. */
  uploading?: boolean;
  stoppedNote: string | null;
  history: Pick<Recent, 'loaded' | 'rows' | 'more' | 'missionOlderThanWindow' | 'present'>;
  /** The newest event seen before Activity opened: someone else's rows past it are new (null: none are). */
  seen?: number | null;
  clock: number;
  selfInitials: string;
  onEndReached?: () => void;
  /** The panel's scroll props; null drawn alone (a test, the development preview). */
  listProps: PanelListProps<HistoryListItem> | null;
};

/** Activity as drawn, from what ActivityMenu read (or the development preview's samples). */
export function ActivityView(props: ActivityViewProps) {
  const { colors } = useTheme();
  const { fixing, history: recent, clock, selfInitials, openItem = openOverActivity } = props;

  const header = (
    <View className="pt-3">
      <MenuHeader title="Activity" leading={props.leading} status={props.status} />
      {fixing.length > 0 ? (
        <View testID="menu-section-Needs fixing" className="gap-3 px-4 pb-4">
          <View accessible accessibilityRole="header" accessibilityLabel={`Needs fixing, ${fixing.length}`} className="flex-row items-center gap-2">
            <Text className="text-xs font-semibold uppercase tracking-widest text-danger">Needs fixing</Text>
            <View testID="needs-fixing-count" className="h-5 min-w-5 items-center justify-center rounded-full bg-danger-badge px-1.5">
              <Text className="text-xs font-bold text-on-danger-badge">{fixing.length}</Text>
            </View>
          </View>
          {fixing.map((row) => (
            <FixingCard key={row.itemId} row={row} message={row.message} openItem={openItem} action={fixingAction(row, props.onDismiss, props.onTryAgain)} />
          ))}
        </View>
      ) : null}
      {/* What else is true, in one place above the list, all spaced alike: set off a little from what's above, close to
          the day heading below, which brings its own space. Synced says nothing here (the badge alone); a file that
          doesn't sync says why and how to change that; changes waiting say when they'll upload; syncing stopped says
          where the team's changes stop. */}
      {props.localNote || props.waitingLine || props.stoppedNote ? (
        <View testID="activity-notes" className="gap-2 px-4 pb-1 pt-2">
          {props.localNote ? <Text className="text-sm text-text-muted">{props.localNote}</Text> : null}
          {props.waitingLine ? (
            <View testID="activity-waiting-summary">
              {props.waitingLine.lead ? <Text className="text-sm font-semibold text-accent">{props.waitingLine.lead}</Text> : null}
              <Text className="text-sm text-text-muted">{props.waitingLine.text}</Text>
            </View>
          ) : null}
          {props.stoppedNote ? <Text className="text-sm text-text-muted">{props.stoppedNote}</Text> : null}
        </View>
      ) : null}
      {recent.loaded && recent.rows.length === 0 ? <EmptyHistory olderThanWindow={recent.missionOlderThanWindow} /> : null}
    </View>
  );

  // Loading more while there is more; at the end, why an older mission's list stops where it does.
  const footer = recent.more ? (
    <View className="items-center py-3">
      <ActivityIndicator testID="history-loading-more" size="small" color={colors['text-muted']} />
    </View>
  ) : recent.loaded && recent.missionOlderThanWindow && recent.rows.length > 0 ? (
    <View className="px-4 pt-3">
      <Text className="text-sm text-text-muted">Changes older than 30 days aren&apos;t kept.</Text>
    </View>
  ) : null;

  const items = withDays(recent.rows, clock);
  const renderItem = ({ item, index }: { item: HistoryListItem; index: number }) =>
    item.type === 'day' ? (
      // After Needs fixing, the first day's heading also names the section, setting it apart.
      <DayHeading label={index === 0 && fixing.length > 0 ? `Recent changes · ${item.label}` : item.label} />
    ) : (
      <HistoryListRow
        row={item.row}
        initials={item.row.self ? selfInitials : initials(item.row.callsign)}
        time={rowTime(item.row.at, clock)}
        opens={item.row.subject === 'map_item' && recent.present.has(item.row.subjectId)}
        // A day's last row has no rule under it: the next day's heading (or the list's end) follows.
        last={items[index + 1]?.type !== 'row'}
        unseen={props.seen != null && item.row.newestSeq !== null && item.row.newestSeq > props.seen}
        uploading={!!props.uploading}
        openItem={openItem}
      />
    );

  // Inside the panel (always, in the app) the list is its scroller; drawn alone, it scrolls itself.
  return (
    <View style={{ flex: 1 }}>
      <FlashList
        {...props.listProps}
        data={items}
        keyExtractor={(item) => item.key}
        getItemType={(item) => item.type}
        renderItem={renderItem}
        // A row also redraws when its time moves on, its item comes or goes, uploading starts or stops, or what was seen loads.
        extraData={[clock, recent.present, props.uploading, props.seen]}
        ListHeaderComponent={header}
        ListFooterComponent={footer}
        onEndReached={props.onEndReached}
        onEndReachedThreshold={0.5}
        // Kept off: the list is newest first, so new changes arrive above the rows in view, and FlashList would scroll to
        // keep those rows in place, pushing the Activity header and its sections up instead of showing the new row.
        maintainVisibleContentPosition={{ disabled: true }}
      />
    </View>
  );
}

const logError = (error: unknown) => console.error('[sync] dismiss or try again failed', error);

/**
 * One row, with a thin line above it (like the Layers list): its kind's icon, its name, and for a problem what happened
 * and the fix (both read out as its hint), with its action (Dismiss, or Try again) when it has one. An item opens over Activity; a
 * mission, an overlay, a deleted row or a problem's row no longer on the phone has nothing to open.
 */
type RowAction = { text: string; icon: IconName; onPress: () => void };

/**
 * What a problem's row offers: Try again for a row refused even restored (nothing to fix; it may sync this time), else
 * Dismiss when it can be dismissed (not one that keeps the only copy, nor on a file that doesn't sync).
 */
function fixingAction(row: FixingRow, onDismiss: ((row: FixingRow) => void) | null, onTryAgain: (row: FixingRow) => void): RowAction | undefined {
  if (row.problem?.code === RESTORE_REFUSED) return { text: 'Try again', icon: 'refresh', onPress: () => onTryAgain(row) };
  if (onDismiss && !row.protects) return { text: 'Dismiss', icon: 'close', onPress: () => onDismiss(row) };
  return undefined;
}

/**
 * One row to fix, as a card set apart from Recent changes: red-edged with a red mark on its icon, or plain when there is
 * nothing to fix (a restored copy refused again, which only needs Try again). Its name (in mono, as on the map), what
 * happened and how to fix it, then Dismiss (or Try again). An item still on the phone opens over Activity.
 */
function FixingCard({ row, message, action, openItem }: { row: ActivityRow; message: ProblemMessage; action?: RowAction; openItem: OpenItem }) {
  const { colors } = useTheme();
  const title = rowTitle(row);
  const category = row.category;
  const opens = !row.deleted && !row.gone && isItem(category);
  const toFix = row.problem?.code !== RESTORE_REFUSED;
  const hint = `${message.what} ${message.fix}`;
  const content = (
    <>
      <View className="h-9 w-9 items-center justify-center rounded-lg bg-surface-raised">
        <Icon name={ROW_ICONS[category]} size={20} color={row.affiliation ? colors[AFFILIATION_COLORS[row.affiliation]] : colors['text-muted']} />
        {toFix ? (
          <View testID="fixing-card-mark" className="absolute -right-1.5 -top-1.5 h-4 w-4 items-center justify-center rounded-full bg-danger-badge">
            <Icon name="exclamation-thick" size={10} color={colors['on-danger-badge']} />
          </View>
        ) : null}
      </View>
      <View className="flex-1 gap-1">
        <View className="flex-row items-center gap-2">
          <Text numberOfLines={1} className={`flex-1 font-mono-heavy text-base ${row.deleted ? 'text-text-muted' : 'text-text'}`}>
            {title}
          </Text>
          {opens ? <Icon name="chevron-right" size={20} color={colors['text-muted']} /> : null}
        </View>
        <Text className="text-base text-text-body">{message.what}</Text>
        <Text className="text-sm text-text-muted">{message.fix}</Text>
      </View>
    </>
  );
  const className = 'flex-row items-start gap-3';
  return (
    <View testID="fixing-card" className={`gap-3 rounded-xl border p-3 ${toFix ? 'border-fixing-card-border bg-fixing-card' : 'border-border bg-surface-input'}`}>
      {opens ? (
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={title}
          accessibilityHint={hint}
          onPress={() => openItem(row.itemId, category)}
          className={`active:opacity-60 ${className}`}>
          {content}
        </Pressable>
      ) : (
        <View accessible accessibilityLabel={title} accessibilityHint={hint} className={className}>
          {content}
        </View>
      )}
      {action ? (
        <View className="flex-row justify-end">
          <MenuButton label={`${action.text} ${title}`} text={action.text} icon={action.icon} compact onPress={action.onPress} />
        </View>
      ) : null}
    </View>
  );
}

/** A day's heading in Recent changes: its name, then a rule to the edge. */
function DayHeading({ label }: { label: string }) {
  return (
    <View accessibilityRole="header" className="flex-row items-center gap-3 px-4 pb-1 pt-4">
      <Text className="text-xs font-semibold uppercase tracking-widest text-text-muted">{label}</Text>
      <View className="h-px flex-1 bg-border" />
    </View>
  );
}

/**
 * Nothing to list: none yet, or, on a mission older than the 30 days kept, none lately (there may be older ones, which
 * aren't kept), so it doesn't claim the mission never changed.
 */
function EmptyHistory({ olderThanWindow }: { olderThanWindow: boolean }) {
  const { colors } = useTheme();
  return (
    <View testID="history-empty" className="items-center gap-2 px-8 py-12">
      <Icon name="history" size={32} color={colors['text-muted']} />
      <Text className="text-center text-lg font-semibold text-text">{olderThanWindow ? 'No changes in the last 30 days' : 'No changes yet'}</Text>
      <Text className="text-center text-base text-text-muted">
        {olderThanWindow ? "Older changes aren't kept." : 'Changes to this mission will show here.'}
      </Text>
    </View>
  );
}

/**
 * Who: their initials (a person when they have no callsign), with the changed thing's kind in the bottom corner and,
 * on a change not seen yet, a blue dot in the top one.
 */
function ActorAvatar({ row, initials: text, unseen }: { row: HistoryRow; initials: string; unseen: boolean }) {
  const { colors } = useTheme();
  const badge = row.affiliation ? colors[AFFILIATION_COLORS[row.affiliation]] : colors['text-muted'];
  return (
    <View className={`h-9 w-9 items-center justify-center rounded-lg ${row.self ? 'border border-border bg-surface-input' : 'bg-surface-raised'}`}>
      {text ? <Text className="font-mono-bold text-sm text-text">{text}</Text> : <Icon name="account-outline" size={18} color={colors['text-muted']} />}
      {/* The panel-colored ring cuts the badge out of the avatar's corner. */}
      <View testID="history-row-badge" className="absolute -bottom-1.5 -right-1.5 h-4 w-4 items-center justify-center rounded-full bg-surface">
        <Icon name={HISTORY_ICONS[row.category]} size={10} color={badge} />
      </View>
      {unseen ? (
        <View testID="history-row-new" className="absolute -left-1 -top-1 h-3.5 w-3.5 items-center justify-center rounded-full bg-surface">
          <View className="h-2.5 w-2.5 rounded-full bg-unseen" />
        </View>
      ) : null}
    </View>
  );
}

/** Word by word, so the sentence wraps between words; an overlay's name stays whole, as a tag. */
function SentencePart({ part }: { part: Segment }) {
  if (part.style === 'overlay') {
    return (
      <View testID="history-overlay-tag" className="max-w-full rounded-md border border-border bg-surface-raised px-1.5">
        <Text className="text-base text-text">{part.text}</Text>
      </View>
    );
  }
  const className = {
    plain: 'text-base text-text-body',
    name: 'font-mono-heavy text-base text-text',
    strong: 'text-base font-bold text-text',
    old: 'text-base text-text-muted line-through',
  }[part.style];
  return (
    <>
      {part.text
        .split(' ')
        .filter(Boolean)
        .map((word, i) => (
          <Text key={i} className={className}>
            {word}
          </Text>
        ))}
    </>
  );
}

/**
 * One change: who (initials, with the changed thing's kind), who did what (callsigns and item names in mono as on the
 * map, overlays as tags, a rename's old name struck through), then when, how many times in a row, and Waiting to upload
 * while it is still only on this phone. An item still on the phone opens over Activity; a deleted one, an overlay, an
 * overlay link or the mission has nothing to open.
 */
const HistoryListRow = memo(function HistoryListRow({
  row,
  initials: avatar,
  time,
  opens,
  last,
  unseen,
  uploading,
  openItem,
}: {
  row: HistoryRow;
  initials: string;
  time: string;
  opens: boolean;
  last: boolean;
  /** Someone else's change not seen before Activity opened: a blue dot on the avatar's corner. */
  unseen: boolean;
  uploading: boolean;
  openItem: OpenItem;
}) {
  const { colors } = useTheme();
  const said = `${row.actor} ${row.text}`;
  const item = opens && row.category !== 'item' && row.category !== 'member' && isItem(row.category) ? row.category : null;
  const edits = row.count > 1 ? `${row.count} edits` : null;
  const hint = [unseen ? 'New' : null, time, edits, row.waiting ? 'Waiting to upload' : null].filter(Boolean).join('. ');
  const actor: Segment = { text: row.actor, style: row.self ? 'strong' : 'name' };
  const content = (
    <>
      <ActorAvatar row={row} initials={avatar} unseen={unseen} />
      <View className="flex-1 gap-1">
        {/* Wraps: a long name or link would otherwise be cut off with no way to read it. */}
        <View className="flex-row flex-wrap items-center gap-x-1.5 gap-y-1">
          {[actor, ...row.parts].map((part, i) => (
            <SentencePart key={i} part={part} />
          ))}
        </View>
        <View className="flex-row items-center gap-2">
          <Text className="font-mono text-sm text-text-muted">{edits ? `${time} · ${edits}` : time}</Text>
          {row.waiting ? (
            <View testID="history-row-waiting" className="shrink">
              <SyncMarkLabel mark="waiting" pulse={uploading} />
            </View>
          ) : null}
        </View>
      </View>
      {item ? <Icon name="chevron-right" size={20} color={colors['text-muted']} /> : null}
    </>
  );
  const className = 'flex-row items-center gap-3 py-3';
  return (
    <View testID="history-row" className={`mx-4 ${last ? '' : 'border-b border-border-subtle'}`}>
      {item ? (
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={said}
          accessibilityHint={hint}
          onPress={() => openItem(row.subjectId, item)}
          className={`active:opacity-60 ${className}`}>
          {content}
        </Pressable>
      ) : (
        <View accessible accessibilityLabel={said} accessibilityHint={hint} className={className}>
          {content}
        </View>
      )}
    </View>
  );
});

export const activityMenu = defineMenu({ id: 'activity', family: 'app', title: 'Activity', icon: 'history', component: ActivityMenu, ownScroll: true, holdUntilReady: true });
