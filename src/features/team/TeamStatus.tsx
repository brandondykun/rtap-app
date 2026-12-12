import type { ReactElement } from 'react';
import { Text } from 'react-native';

import { TEAM_MENU } from '@/features/live/messages';

/**
 * A row's status in words (the row's marker already shows the state): an active one reads "Active" in green and its
 * detail muted ("· map open"); the rest are muted. Decorative to screen readers: the row reads the full status as its value.
 */
export function TeamStatus({ detail, text }: { detail?: string; text?: string }): ReactElement {
  return (
    <Text accessible={false} importantForAccessibility="no" numberOfLines={1} className="text-sm text-text-muted">
      {detail !== undefined ? (
        <>
          <Text testID="team-status-active" className="font-bold text-success">
            {TEAM_MENU.active}
          </Text>
          {` · ${detail}`}
        </>
      ) : (
        text
      )}
    </Text>
  );
}
