import { Pressable, Text, View } from 'react-native';
import { from, map, switchMap } from 'rxjs';

import { MenuButton } from '@/components/menu/MenuButton';
import { MenuHeader } from '@/components/menu/MenuHeader';
import { MenuSection } from '@/components/menu/MenuSection';
import { Icon, type IconName } from '@/components/ui/Icon';
import { ITEM_COPY, openItemMenu } from '@/features/map-items/menus/item-menus';
import { defineMenu, type MenuComponentProps } from '@/features/menus/define-menu';
import type { ItemCategory } from '@/features/symbology/categories';
import { useObservable } from '@/hooks/use-observable';
import { useCommandContext } from '@/lib/db/command-context-provider';
import { problemMessage, type ProblemMessage } from '@/lib/sync/problem-messages';
import { dismissProblem, RESTORE_REFUSED } from '@/lib/sync/problems';
import { useMenu } from '@/stores/menu';
import { useTheme } from '@/theme/ThemeProvider';

import { problemNames } from '../problem-toast';
import { observeMissionActivity, type ActivityRow, type DeletedKind } from '../repository';
import { syncLimits } from '../sync-controller';

type FixingRow = ActivityRow & { message: ProblemMessage };
type Activity = { loaded: boolean; fixing: FixingRow[]; waiting: ActivityRow[]; waitingByKind: Record<ItemCategory, number> };

const NOT_LOADED: Activity = { loaded: false, fixing: [], waiting: [], waitingByKind: { unit: 0, point: 0, line: 0, polygon: 0 } };

/** The toolbar's icon for each item kind (as on the Layers tabs); an overlay's and a mission's own. */
const ROW_ICONS: Record<ActivityRow['category'], IconName> = {
  unit: 'rhombus-outline',
  point: 'map-marker-outline',
  line: 'vector-polyline',
  polygon: 'pentagon-outline',
  overlay: 'layers-triple-outline',
  mission: 'map-outline',
};

const DELETED_TITLES: Record<DeletedKind, string> = { item: 'Deleted item', overlay: 'Deleted overlay', link: 'Removed from an overlay' };

const KIND_ORDER: readonly ItemCategory[] = ['unit', 'point', 'line', 'polygon'];

/** "2 units, 1 line": each kind with something waiting, in toolbar order. Empty when none of a known kind waits. */
export function waitingSummary(byKind: Record<ItemCategory, number>): string {
  return KIND_ORDER.filter((k) => byKind[k] > 0)
    .map((k) => `${byKind[k]} ${ITEM_COPY[k].noun}${byKind[k] === 1 ? '' : 's'}`)
    .join(', ');
}

const isItem = (category: ActivityRow['category']): category is ItemCategory => category !== 'overlay' && category !== 'mission';

function rowTitle(row: ActivityRow): string {
  if (row.deleted) return DELETED_TITLES[row.deleted];
  if (row.name) return row.name;
  return isItem(row.category) ? ITEM_COPY[row.category].title : row.category === 'overlay' ? 'Overlay' : 'Mission';
}

/**
 * The open mission's sync activity: what the server refused (or a pre-check found it would), each with what happened
 * and how to fix it, then the changes still waiting to upload. Tapping an item opens it over Activity, whose Back
 * returns here. A refused or set-aside change can be dismissed (forgotten), except a restored copy refused again, whose
 * problem keeps the only copy. A file that doesn't sync lists only its problems (its pre-check's, fixed by editing).
 */
export function ActivityMenu({ missionId }: MenuComponentProps<'activity'>) {
  const ctx = useCommandContext();
  const back = useMenu((s) => s.back);
  const close = useMenu((s) => s.closeMenu);
  const drilled = useMenu((s) => s.stack.length > 1);
  const activity = useObservable<Activity>(
    () =>
      observeMissionActivity(ctx.db, missionId, ctx.synced).pipe(
        // The newest activity only: a slower name lookup for an older one is dropped.
        switchMap((a) =>
          from(Promise.all(a.fixing.map(async (row) => ({ ...row, message: problemMessage(row.problem!, await problemNames(ctx.db, row.problem!, syncLimits())) })))).pipe(
            map((fixing): Activity => ({ loaded: true, fixing, waiting: a.waiting, waitingByKind: a.waitingByKind })),
          ),
        ),
      ),
    NOT_LOADED,
    [ctx, missionId],
  );
  const summary = waitingSummary(activity.waitingByKind);
  const empty = activity.loaded && activity.fixing.length === 0 && activity.waiting.length === 0;

  return (
    <View className="pt-3">
      <MenuHeader
        title="Activity"
        leading={drilled ? { label: 'Back', icon: 'chevron-left', iconOnly: true, onPress: back } : { label: 'Close', icon: 'close', iconOnly: true, onPress: close }}
      />
      {empty ? (
        <MenuSection>
          <Text className="text-sm text-text-muted">{ctx.synced ? 'Everything is synced.' : 'This mission stays on this phone. Subscribe to sync it.'}</Text>
        </MenuSection>
      ) : null}
      {activity.fixing.length > 0 ? (
        <MenuSection label="Needs fixing">
          <View>
            {activity.fixing.map((row) => (
              <ActivityListRow
                key={row.itemId}
                row={row}
                what={row.message.what}
                fix={row.message.fix}
                onDismiss={ctx.synced && row.problem?.code !== RESTORE_REFUSED ? () => void dismissProblem(ctx.db, row.itemId).catch(logError) : undefined}
              />
            ))}
          </View>
        </MenuSection>
      ) : null}
      {activity.waiting.length > 0 ? (
        <MenuSection label="Waiting to upload">
          {summary ? (
            <Text testID="activity-waiting-summary" className="text-sm text-text-muted">
              {summary}
            </Text>
          ) : null}
          <View>
            {activity.waiting.map((row) => (
              <ActivityListRow key={row.itemId} row={row} />
            ))}
          </View>
        </MenuSection>
      ) : null}
      {/* The mission's history goes here, once it is shared. */}
    </View>
  );
}

const logError = (error: unknown) => console.error('[sync] dismiss failed', error);

/**
 * One row, with a thin line above it (like the Layers list): its kind's icon, its name, and for a problem what happened
 * and the fix (both read out as its hint), with Dismiss when it can be dismissed. An item opens over Activity; a
 * mission, an overlay, a deleted row or a problem's row no longer on the phone has nothing to open.
 */
function ActivityListRow({ row, what, fix, onDismiss }: { row: ActivityRow; what?: string; fix?: string; onDismiss?: () => void }) {
  const { colors } = useTheme();
  const title = rowTitle(row);
  const category = row.category;
  const opens = !row.deleted && !row.gone && isItem(category);
  const hint = [what, fix].filter(Boolean).join(' ') || undefined;
  const content = (
    <>
      <View className="w-7 items-center">
        <Icon name={ROW_ICONS[category]} size={20} color={colors['text-muted']} />
      </View>
      <View className="flex-1 gap-0.5">
        <Text numberOfLines={1} className={`font-mono text-base ${row.deleted ? 'text-text-muted' : 'text-text'}`}>
          {title}
        </Text>
        {what ? <Text className="text-sm text-text">{what}</Text> : null}
        {fix ? <Text className="text-sm text-text-muted">{fix}</Text> : null}
      </View>
      {opens ? <Icon name="chevron-right" size={20} color={colors['text-muted']} /> : null}
    </>
  );
  const className = 'flex-row items-center gap-3 py-2.5';
  const main = opens ? (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={title}
      accessibilityHint={hint}
      onPress={() => openItemMenu(row.itemId, category, { drill: true })}
      className={`active:opacity-60 ${className}`}>
      {content}
    </Pressable>
  ) : (
    <View accessible accessibilityLabel={title} accessibilityHint={hint} className={className}>
      {content}
    </View>
  );
  return (
    <View className="border-t border-border">
      {main}
      {onDismiss ? (
        <View className="flex-row justify-end pb-2.5">
          <MenuButton label={`Dismiss ${title}`} text="Dismiss" icon="close" compact onPress={onDismiss} />
        </View>
      ) : null}
    </View>
  );
}

export const activityMenu = defineMenu({ id: 'activity', family: 'app', title: 'Activity', icon: 'history', component: ActivityMenu });
