import { Text, View } from 'react-native';
import type { SwipeableMethods } from 'react-native-gesture-handler/ReanimatedSwipeable';

import { Icon } from '@/components/ui/Icon';
import { useTheme } from '@/theme/ThemeProvider';

import { formatLastOpened } from '../format';
import { mgrsSquare, totalItems } from '../mission-list';
import type { CategoryCounts, MissionSummary } from '../repository';
import { CountsRow } from './CategoryCounts';
import { MissionSwipeRow } from './MissionSwipeRow';
import { MissionThumb } from './MissionThumb';

export type CardProps = {
  mission: MissionSummary;
  counts: CategoryCounts;
  now: number;
  onOpen: () => void;
  onRename: () => void;
  onDelete: () => void;
  onOpenActions: (row: SwipeableMethods) => void;
};

/**
 * A mission in the list: thumbnail, name, when it was opened and where, and its counts. The last-opened mission sorts
 * with the rest but stands out: amber edge, warm fill, a LAST OPENED badge and an amber chevron.
 */
export function MissionCard({ mission, counts, now, onOpen, onRename, onDelete, onOpenActions, lastOpened = false }: CardProps & { lastOpened?: boolean }) {
  const { colors } = useTheme();
  const opened = formatLastOpened(mission.lastOpenedAt, now);
  const square = mission.lastOpenedAt !== null && mission.camera ? mgrsSquare(mission.camera.center) : null;
  return (
    <MissionSwipeRow
      name={mission.name}
      hint={lastOpened ? 'Last opened' : undefined}
      onPress={onOpen}
      onRename={onRename}
      onDelete={onDelete}
      onOpenActions={onOpenActions}
      className={`flex-row items-center gap-4 rounded-2xl p-3 ${lastOpened ? 'border-2 border-accent bg-accent-wash' : 'border border-border-subtle bg-surface'}`}>
      <MissionThumb missionId={mission.id} snapshot={mission.snapshot} className="h-[62px] w-[62px] rounded-xl" iconSize={24} />
      <View className="flex-1 gap-1">
        <View className="flex-row items-center gap-2">
          <Text numberOfLines={1} className="shrink text-lg font-bold text-text">
            {mission.name}
          </Text>
          {lastOpened ? (
            <View testID="mission-card-last-opened" className="flex-row items-center gap-1.5 rounded-md bg-accent-tag px-2 py-0.5">
              <View className="h-1.5 w-1.5 rounded-full bg-accent" />
              <Text numberOfLines={1} className="font-mono-bold text-[11px] uppercase tracking-[1.5px] text-accent">
                Last opened
              </Text>
            </View>
          ) : null}
        </View>
        <Text numberOfLines={1} className="text-sm text-text-muted">
          {opened}
          {square ? (
            <>
              {' · '}
              <Text className="font-mono-bold text-text">{square}</Text>
            </>
          ) : null}
        </Text>
        {totalItems(counts) === 0 ? <Text className="text-sm text-text-muted">Empty — nothing plotted yet</Text> : <CountsRow counts={counts} />}
      </View>
      <Icon name="chevron-right" size={24} color={lastOpened ? colors.accent : colors['text-muted']} />
    </MissionSwipeRow>
  );
}
