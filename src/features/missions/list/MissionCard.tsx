import { Pressable, Text, View } from 'react-native';

import { Icon } from '@/components/ui/Icon';
import { TEAM_MENU } from '@/features/live/messages';
import type { SyncMark } from '@/features/sync/repository';
import { SyncMarkLabel } from '@/features/sync/ui/SyncMarkLabel';
import {
  HOST,
  LAST_OPENED_TAG,
  membersCount,
  membersLabel,
  membersWord,
  PLACE_TAG,
  RUN_TAG,
  runWhen,
  YOU_HOST,
  type MissionKind,
  type MissionPlace,
} from '@/features/sharing/messages';
import type { RunState } from '@/features/sharing/mission-run';
import { useSyncConnection } from '@/stores/sync-connection';
import { useTheme } from '@/theme/ThemeProvider';

import { formatAgo, formatLastOpened } from '../format';
import { totalItems } from '../mission-list';
import type { CategoryCounts, MissionSummary } from '../repository';
import { CountsRow } from './CategoryCounts';
import { MissionPressRow } from './MissionPressRow';
import { MissionThumb } from './MissionThumb';
import { PlaceTag, RunTag } from './RunTag';

/**
 * A shared mission as its card shows it: who hosts it (null: you) and its members and seats (null when none are known),
 * whether it runs and since when (`at`, ms; null when not known), and whether its Op Pass running out stopped it.
 */
export type CardShare = { host: string | null; members: number; seats: number | null; run: RunState; at: number | null; passRanOut?: boolean };

export type CardProps = {
  mission: MissionSummary;
  counts: CategoryCounts;
  now: number;
  onOpen: () => void;
  /** Its ⋯ sheet (Start sharing, Team, Rename, Delete…); without it the card ends in a chevron. */
  onMenu?: () => void;
  /** Its sync mark; null (or left out) on a file that doesn't sync. Only shown when it isn't synced. */
  mark?: SyncMark | null;
  /** Hosting or Joined (with `share`), or Personal. */
  kind?: MissionKind;
  share?: CardShare | null;
  /** A Personal card's tag: synced to the cloud or only on this device (null or left out: none). */
  place?: MissionPlace | null;
  /** Join requests waiting on it for the user to answer: an amber tag (0 or left out: none) that opens Team (`onWaiting`). */
  waiting?: number;
  onWaiting?: () => void;
};

/**
 * What a screen reader says after the mission's name: last opened, who hosts it and its members, whether it runs; or
 * where a personal one is.
 */
export function cardHint(lastOpened: boolean, share: CardShare | null, when: string | null, place: MissionPlace | null = null): string | undefined {
  return (
    [
      lastOpened ? 'Last opened' : null,
      share ? membersLabel(share.host, share.members, share.seats) : null,
      share ? [RUN_TAG[share.run], when].filter(Boolean).join(', ') : null,
      place ? PLACE_TAG[place] : null,
    ]
      .filter(Boolean)
      .join('. ') || undefined
  );
}

/**
 * A mission in the list: thumbnail, name, and its counts. A shared one (Hosting or Joined) says who hosts it with its
 * members and seats ("You host · 6/9 members", the count amber when full), then its run tag (RUNNING, ENDED, STOPPED in
 * red, NOT STARTED) and when that happened; a personal one its SYNCED or ON DEVICE tag and when it was last opened.
 * The last-opened mission stands out: amber edge, warm fill, a LAST mark and an amber chevron. The sync mark shows after
 * the counts only when the mission isn't synced (Waiting to upload, pulsing while it uploads; Needs fixing).
 */
export function MissionCard({
  mission,
  counts,
  now,
  onOpen,
  onMenu,
  mark = null,
  kind = 'local',
  share = null,
  place = null,
  waiting = 0,
  onWaiting,
  lastOpened = false,
}: CardProps & { lastOpened?: boolean }) {
  const { colors } = useTheme();
  // Connected, a mission's waiting changes are uploading now: its mark pulses, as in Activity.
  const connected = useSyncConnection((s) => s.connected);
  const shared = kind !== 'local' && share !== null ? share : null;
  const tag = shared === null ? place : null;
  const full = shared !== null && shared.seats !== null && shared.members >= shared.seats;
  const ago = shared?.at != null ? formatAgo(null, shared.at, now) : null;
  const when =
    shared === null || shared.run === 'not_started' || ago === null
      ? null
      : runWhen(shared.run, ago, { host: shared.host === null, passRanOut: shared.passRanOut });
  const opened = shared === null || shared.run === 'not_started' ? (mission.lastOpenedAt === null ? 'Never opened' : `Opened ${formatLastOpened(mission.lastOpenedAt, now)}`) : null;
  return (
    <MissionPressRow
      name={mission.name}
      hint={cardHint(lastOpened, shared, when ?? opened, tag)}
      onPress={onOpen}
      onMenu={onMenu}
      className={`flex-row items-center gap-4 rounded-2xl p-3 ${lastOpened ? 'border-2 border-accent bg-accent-selected' : 'border border-border-subtle bg-surface'}`}>
      <View testID="mission-card-thumb">
        <MissionThumb missionId={mission.id} snapshot={mission.snapshot} className="h-[62px] w-[62px] rounded-xl" iconSize={24} />
        {waiting > 0 ? (
          // Over the picture's top right corner, ringed in the screen's color so it stands clear of the picture.
          <Pressable
            testID="mission-card-waiting"
            accessibilityRole="button"
            accessibilityLabel={TEAM_MENU.requestsWaiting(waiting)}
            onPress={onWaiting}
            hitSlop={10}
            className="absolute -right-[9px] -top-[9px] h-[30px] flex-row items-center gap-[3px] rounded-full border-[3px] border-surface-sunken bg-accent px-[7px] active:opacity-60">
            <Icon name="account-clock" size={14} color={colors['on-accent']} />
            <Text className="font-mono-bold text-[13px] text-on-accent">{waiting}</Text>
          </Pressable>
        ) : null}
      </View>
      <View className="flex-1 gap-1">
        <View className="flex-row items-center gap-2">
          <Text numberOfLines={1} className="shrink text-lg font-bold text-text">
            {mission.name}
          </Text>
          {lastOpened ? (
            <View testID="mission-card-last-opened" className="flex-row items-center gap-1.5 rounded-md bg-accent-selected-tag px-2 py-0.5">
              <View className="h-1.5 w-1.5 rounded-full bg-accent" />
              <Text numberOfLines={1} className="font-mono-bold text-[11px] uppercase tracking-[1.5px] text-accent">
                {LAST_OPENED_TAG}
              </Text>
            </View>
          ) : null}
        </View>
        {shared ? (
          <View testID="mission-card-members" className="flex-row items-center gap-1.5">
            <Icon name={shared.host === null ? 'access-point' : 'account-multiple-outline'} size={16} color={colors['text-muted']} />
            <Text numberOfLines={1} className="shrink text-sm text-text-body">
              {shared.host === null ? (
                YOU_HOST
              ) : (
                <>
                  {`${HOST} `}
                  <Text className="font-mono-bold text-text">{shared.host}</Text>
                </>
              )}
              {' · '}
              <Text testID="mission-card-seats" className={`font-mono-bold ${full ? 'text-accent' : 'text-text'}`}>
                {membersCount(shared.members, shared.seats)}
              </Text>
              {` ${membersWord(shared.members, shared.seats)}`}
            </Text>
          </View>
        ) : null}
        {shared && shared.run !== 'not_started' ? (
          <View className="flex-row flex-wrap items-center gap-x-2 gap-y-1">
            <RunTag state={shared.run} />
            {when ? (
              <Text numberOfLines={1} className="shrink text-sm text-text-muted">
                {when}
              </Text>
            ) : null}
          </View>
        ) : (
          <View className="flex-row flex-wrap items-center gap-x-2 gap-y-1">
            {shared ? <RunTag state="not_started" /> : tag ? <PlaceTag place={tag} /> : null}
            <Text numberOfLines={1} className="shrink text-sm text-text-muted">
              {opened}
            </Text>
          </View>
        )}
        <View className="flex-row flex-wrap items-center justify-between gap-x-4 gap-y-1">
          {totalItems(counts) === 0 ? <Text className="text-sm text-text-muted">Empty — nothing plotted yet</Text> : <CountsRow counts={counts} />}
          {mark && mark !== 'synced' ? <SyncMarkLabel mark={mark} pulse={mark === 'waiting' && connected} /> : null}
        </View>
      </View>
      {onMenu ? (
        <Pressable
          testID="mission-card-menu"
          accessibilityRole="button"
          accessibilityLabel={`More for ${mission.name}`}
          onPress={onMenu}
          hitSlop={8}
          className="-mr-1 h-11 w-10 items-center justify-center rounded-xl active:opacity-60">
          <Icon name="dots-horizontal" size={24} color={lastOpened ? colors.accent : colors['text-muted']} />
        </Pressable>
      ) : (
        <Icon name="chevron-right" size={24} color={lastOpened ? colors.accent : colors['text-muted']} />
      )}
    </MissionPressRow>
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
          <Text className="text-sm text-text-muted">{"Didn't sync. It's saved on this device."}</Text>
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
