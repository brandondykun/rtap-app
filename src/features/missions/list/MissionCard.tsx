import { Pressable, Text, View } from 'react-native';
import type { SwipeableMethods } from 'react-native-gesture-handler/ReanimatedSwipeable';

import { Icon } from '@/components/ui/Icon';
import type { SyncMark } from '@/features/sync/repository';
import { SyncMarkLabel } from '@/features/sync/ui/SyncMarkLabel';
import { LOCKED_LINE } from '@/features/sharing/messages';
import type { RunState } from '@/features/sharing/mission-run';
import { useSyncConnection } from '@/stores/sync-connection';
import { useTheme } from '@/theme/ThemeProvider';

import { formatLastOpened } from '../format';
import { mgrsSquare, totalItems } from '../mission-list';
import type { CategoryCounts, MissionSummary } from '../repository';
import { CountsRow } from './CategoryCounts';
import { MissionSwipeRow } from './MissionSwipeRow';
import { MissionThumb } from './MissionThumb';
import { RunTag } from './RunTag';
import { cardHint, SharedTag, type CardShare } from './SharedTag';

export type CardProps = {
  mission: MissionSummary;
  counts: CategoryCounts;
  now: number;
  onOpen: () => void;
  /** Left out for a shared mission the user doesn't own (see MissionSwipeRow). */
  onRename?: () => void;
  onDelete?: () => void;
  onLeave?: () => void;
  onOpenActions: (row: SwipeableMethods) => void;
  /** Its sync mark; null (or left out) on a file that doesn't sync. */
  mark?: SyncMark | null;
  /** The user's place in it when it's shared; null (or left out) for a mission only on this phone. */
  shared?: CardShare | null;
  /** A member's shared mission that isn't running: dimmed, with a lock and why; a tap asks (Missions' popup). */
  locked?: boolean;
  /** Whether it runs (shares) now, or why not: the run tag under its name. One only on this phone was never started. */
  run?: RunState;
};

/**
 * A mission in the list: thumbnail, name, when it was opened and where, and its counts. The last-opened mission sorts
 * with the rest but stands out: amber edge, warm fill, a LAST OPENED badge and an amber chevron. A synced file's missions
 * show their sync mark after the counts (it wraps under them when there is no room); Waiting to upload pulses while
 * it uploads. A shared mission carries the shared mark (Shared · members, Owner or Member) under its name. A locked one
 * is dimmed, says why under its name, and ends in a lock instead of the chevron. Every card has its run tag (RUNNING, or
 * NOT STARTED, ENDED, STOPPED) under its name, beside the shared mark.
 */
export function MissionCard({
  mission,
  counts,
  now,
  onOpen,
  onRename,
  onDelete,
  onLeave,
  onOpenActions,
  mark = null,
  shared = null,
  locked = false,
  run = 'not_started',
  lastOpened = false,
}: CardProps & { lastOpened?: boolean }) {
  const { colors } = useTheme();
  // Connected, a mission's waiting changes are uploading now: its mark pulses, as in Activity.
  const connected = useSyncConnection((s) => s.connected);
  const opened = formatLastOpened(mission.lastOpenedAt, now);
  const square = mission.lastOpenedAt !== null && mission.camera ? mgrsSquare(mission.camera.center) : null;
  // Locked: everything but the locked line fades, the thumbnail most, so the card reads as out of reach at a glance.
  const dim = locked ? 'opacity-40' : '';
  return (
    <MissionSwipeRow
      name={mission.name}
      hint={cardHint(lastOpened, shared, locked, run)}
      onPress={onOpen}
      onRename={onRename}
      onDelete={onDelete}
      onLeave={onLeave}
      onOpenActions={onOpenActions}
      className={`flex-row items-center gap-4 rounded-2xl p-3 ${lastOpened ? 'border-2 border-accent bg-accent-selected' : 'border border-border-subtle bg-surface'}`}>
      <View testID="mission-card-thumb" className={locked ? 'opacity-30' : undefined}>
        <MissionThumb missionId={mission.id} snapshot={mission.snapshot} className="h-[62px] w-[62px] rounded-xl" iconSize={24} />
      </View>
      <View className="flex-1 gap-1">
        <View className={`flex-row items-center gap-2 ${dim}`}>
          <Text numberOfLines={1} className="shrink text-lg font-bold text-text">
            {mission.name}
          </Text>
          {lastOpened ? (
            <View testID="mission-card-last-opened" className="flex-row items-center gap-1.5 rounded-md bg-accent-selected-tag px-2 py-0.5">
              <View className="h-1.5 w-1.5 rounded-full bg-accent" />
              <Text numberOfLines={1} className="font-mono-bold text-[11px] uppercase tracking-[1.5px] text-accent">
                Last opened
              </Text>
            </View>
          ) : null}
        </View>
        <View className={`flex-row flex-wrap items-center gap-1.5 ${dim}`}>
          <RunTag state={run} />
          {shared ? <SharedTag role={shared.role} members={shared.members} /> : null}
        </View>
        {locked ? (
          <View testID="mission-card-locked" className="flex-row items-center gap-1.5">
            <Icon name="lock" size={14} color={colors.text} />
            <Text numberOfLines={1} className="shrink text-sm font-semibold text-text">
              {LOCKED_LINE}
            </Text>
          </View>
        ) : null}
        <Text numberOfLines={1} className={`text-sm text-text-muted ${dim}`}>
          {opened}
          {square ? (
            <>
              {' · '}
              <Text className="font-mono-bold text-text">{square}</Text>
            </>
          ) : null}
        </Text>
        <View className={`flex-row flex-wrap items-center gap-x-4 gap-y-1 ${dim}`}>
          {totalItems(counts) === 0 ? <Text className="text-sm text-text-muted">Empty — nothing plotted yet</Text> : <CountsRow counts={counts} />}
          {mark ? <SyncMarkLabel mark={mark} pulse={mark === 'waiting' && connected} /> : null}
        </View>
      </View>
      <Icon name={locked ? 'lock' : 'chevron-right'} size={24} color={lastOpened ? colors.accent : colors['text-muted']} />
    </MissionSwipeRow>
  );
}

/**
 * A mission refused even restored, from its hidden originals: dimmed, it can't be opened (or edited or deleted) until it
 * syncs. It says it's kept on this phone, with Try again (puts it back and uploads it again).
 */
export function RefusedMissionCard({ missionId, name, counts, onTryAgain }: { missionId: string; name: string; counts: CategoryCounts; onTryAgain: () => void }) {
  const { colors } = useTheme();
  return (
    <View testID="refused-mission-card" className="gap-3 rounded-2xl border border-border-subtle bg-surface p-3">
      <View className="flex-row items-center gap-4 opacity-50">
        <MissionThumb missionId={missionId} snapshot={null} className="h-[62px] w-[62px] rounded-xl" iconSize={24} />
        <View className="flex-1 gap-1">
          <Text numberOfLines={1} className="text-lg font-bold text-text">
            {name}
          </Text>
          <Text className="text-sm text-text-muted">{"Didn't sync. It's saved on this phone."}</Text>
          {totalItems(counts) === 0 ? <Text className="text-sm text-text-muted">Empty — nothing plotted yet</Text> : <CountsRow counts={counts} />}
        </View>
      </View>
      <View className="flex-row justify-end">
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={`Try again ${name}`}
          onPress={onTryAgain}
          className="h-10 flex-row items-center gap-1 rounded-lg border border-border bg-surface-raised px-4 active:opacity-60">
          <Icon name="refresh" size={18} color={colors.text} />
          <Text className="font-semibold text-text">Try again</Text>
        </Pressable>
      </View>
    </View>
  );
}
