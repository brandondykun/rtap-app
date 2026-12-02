import { Pressable, Text, View } from 'react-native';

import { Icon } from '@/components/ui/Icon';
import { HOST, membersCount, SHARE_CAPTION, START_SHARING, STOP_SHARING, YOU_HOST } from '@/features/sharing/messages';
import type { RunState } from '@/features/sharing/mission-run';
import { useTheme } from '@/theme/ThemeProvider';

import { formatDuration } from '../format';
import { MissionThumb } from '../list/MissionThumb';
import { RunTag } from '../list/RunTag';
import type { MissionSnapshot } from '../repository';

/** Who shares it and how full it is, for the sheet's header: null for a mission only on this device. */
export type SheetShare = { run: RunState; host: string | null; members: number; seats: number | null };

/**
 * The top of a mission's ⋯ sheet, beside its ✕: its map picture and name, then (shared) its run tag and "You host ·
 * 4/300", or that it is only on this device.
 */
export function MissionSheetHeader({ missionId, name, snapshot, share }: { missionId: string; name: string; snapshot: MissionSnapshot | null; share: SheetShare | null }) {
  const full = share !== null && share.seats !== null && share.members >= share.seats;
  return (
    <View testID="mission-sheet-header" className="flex-row items-center gap-3">
      <MissionThumb missionId={missionId} snapshot={snapshot} className="h-14 w-14 rounded-xl" iconSize={22} />
      <View className="flex-1 gap-1">
        <Text accessibilityRole="header" numberOfLines={1} className="text-xl font-bold text-text">
          {name}
        </Text>
        {share ? (
          <View className="flex-row flex-wrap items-center gap-x-2 gap-y-1">
            <RunTag state={share.run} />
            <Text testID="mission-sheet-members" numberOfLines={1} className="shrink text-sm text-text-body">
              {share.host === null ? YOU_HOST : `${HOST} ${share.host}`}
              {' · '}
              <Text className={`font-mono-bold ${full ? 'text-accent' : 'text-text'}`}>{membersCount(share.members, share.seats)}</Text>
            </Text>
          </View>
        ) : (
          <Text className="text-sm text-text-muted">{SHARE_CAPTION.local}</Text>
        )}
      </View>
    </View>
  );
}

/** What the sheet's main button does: start sharing (amber), or stop it while it runs (neutral, a red stop). */
export type ShareAction = { kind: 'start'; caption: string; onPress: () => void } | { kind: 'stop'; since: number | null; now: number; onPress: () => void };

/**
 * The sheet's main action, with what it means under it: Start sharing (the amber button, a play mark in a dark disc),
 * or Stop sharing (a raised button with a stop mark in a red disc) over "Live for 1 h 12 m".
 */
export function ShareActionButton({ action, short = false }: { action: ShareAction; short?: boolean }) {
  const { colors } = useTheme();
  const start = action.kind === 'start';
  return (
    <View className="gap-2">
      <Pressable
        testID="mission-sheet-share"
        accessibilityRole="button"
        accessibilityLabel={start ? START_SHARING : STOP_SHARING}
        onPress={action.onPress}
        className={`h-14 flex-row items-center justify-center gap-3 rounded-xl px-5 active:opacity-60 ${start ? 'bg-accent' : 'border border-border bg-surface-raised'}`}>
        <View className={`h-8 w-8 items-center justify-center rounded-full ${start ? 'bg-on-accent' : 'bg-danger-subtle'}`}>
          <Icon name={start ? 'play' : 'stop'} size={18} color={start ? colors.accent : colors.danger} />
        </View>
        <Text className={`text-lg font-bold ${start ? 'text-on-accent' : 'text-text'}`}>{start ? START_SHARING : STOP_SHARING}</Text>
      </Pressable>
      {start ? (
        <Text testID="mission-sheet-caption" className={`text-sm text-text-muted ${short ? '' : 'text-center'}`}>
          {action.caption}
        </Text>
      ) : (
        <View testID="mission-sheet-caption" className={`flex-row items-center gap-1.5 ${short ? '' : 'justify-center'}`}>
          <View className="h-1.5 w-1.5 rounded-full bg-success" />
          <Text className="shrink text-sm text-text-muted">
            <Text className="font-bold text-success">{SHARE_CAPTION.live}</Text>
            {action.since === null ? '' : ` for ${formatDuration(action.now - action.since)}`}
            {short ? '' : SHARE_CAPTION.liveMore}
          </Text>
        </View>
      )}
    </View>
  );
}
