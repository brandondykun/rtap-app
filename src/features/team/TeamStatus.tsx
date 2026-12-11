import type { ReactElement } from 'react';
import { Text, View } from 'react-native';

import { Icon, type IconName } from '@/components/ui/Icon';
import { TEAM_MENU } from '@/features/live/messages';
import { useTheme } from '@/theme/ThemeProvider';

import type { MarkerState } from './roster';

/** What leads a status line: green while active, grey once last seen (a ring when from the background, as the hollow marker), off when not sharing. */
export type StatusMark = 'active' | 'active-background' | 'seen' | 'seen-background' | 'off';

export function statusMark(state: MarkerState): StatusMark {
  switch (state) {
    case 'live':
      return 'active';
    case 'background':
      return 'active-background';
    case 'stale-live':
      return 'seen';
    case 'stale-background':
      return 'seen-background';
    case 'none':
      return 'off';
  }
}

const MARK_ICON: Record<StatusMark, IconName> = {
  active: 'circle',
  'active-background': 'circle-outline',
  seen: 'circle',
  'seen-background': 'circle-outline',
  off: 'map-marker-off-outline',
};

/**
 * A row's status: a small mark, then the words. An active one reads "Active" in green and its detail muted ("· map
 * open"); the rest are muted. Decorative to screen readers: the row reads the full status as its value.
 */
export function TeamStatus({ mark, detail, text }: { mark: StatusMark; detail?: string; text?: string }): ReactElement {
  const { colors } = useTheme();
  const active = mark === 'active' || mark === 'active-background';
  const off = mark === 'off';
  return (
    <View testID={`team-status-${mark}`} accessible={false} importantForAccessibility="no" className="flex-row items-center gap-1.5">
      <Icon name={MARK_ICON[mark]} size={off ? 14 : 10} color={active ? colors.success : colors['text-muted']} />
      {active ? (
        <Text numberOfLines={1} className="flex-1 text-sm text-text-muted">
          <Text className="font-bold text-success">{TEAM_MENU.active}</Text>
          {` · ${detail ?? ''}`}
        </Text>
      ) : (
        <Text numberOfLines={1} className="flex-1 text-sm text-text-muted">
          {text}
        </Text>
      )}
    </View>
  );
}
