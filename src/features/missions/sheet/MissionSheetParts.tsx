import { Text, View } from 'react-native';

import { HOST, membersCount, SHARE_CAPTION, YOU_HOST } from '@/features/sharing/messages';
import type { RunState } from '@/features/sharing/mission-run';
import { ShareButton } from '@/features/sharing/ui/ShareButton';

import { formatDuration } from '../format';
import { MissionThumb } from '../list/MissionThumb';
import { RunTag } from '../list/RunTag';
import type { MissionSnapshot } from '../repository';

/** Who shares it and how full it is, for the sheet's header: null for a mission only on this device. */
export type SheetShare = { run: RunState; host: string | null; members: number; seats: number | null };

/**
 * The top of a mission's ⋯ sheet, beside its ✕: its map picture and name, then (shared) its run tag and "You host ·
 * 4/300", or (personal) that it is only on this device, or synced to the user's devices (`synced`).
 */
export function MissionSheetHeader({
  missionId,
  name,
  snapshot,
  share,
  synced = false,
}: {
  missionId: string;
  name: string;
  snapshot: MissionSnapshot | null;
  share: SheetShare | null;
  synced?: boolean;
}) {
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
          <Text className="text-sm text-text-muted">{synced ? SHARE_CAPTION.synced : SHARE_CAPTION.local}</Text>
        )}
      </View>
    </View>
  );
}

/** What the sheet's main button does: start sharing (amber), or stop it while it runs (neutral, a red stop). */
export type ShareAction = { kind: 'start'; caption: string; onPress: () => void } | { kind: 'stop'; since: number | null; now: number; onPress: () => void };

/**
 * The sheet's main action, with what it means under it: Start sharing, or End sharing over "Live for 1 h 12 m" (the
 * same ShareButton as Team's).
 */
export function ShareActionButton({ action, short = false }: { action: ShareAction; short?: boolean }) {
  const start = action.kind === 'start';
  return (
    <View className="gap-2">
      <View testID="mission-sheet-share">
        <ShareButton kind={action.kind} onPress={action.onPress} />
      </View>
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
