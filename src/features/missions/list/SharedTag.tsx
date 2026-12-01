import { Text, View } from 'react-native';

import { Icon } from '@/components/ui/Icon';
import type { RunState } from '@/features/sharing/mission-run';
import { LOCKED_LINE, RUN_TAG, SHARE_ROLE_LABEL, sharedCount, sharedLabel } from '@/features/sharing/messages';
import type { MissionShare } from '@/features/sharing/roles';
import { useTheme } from '@/theme/ThemeProvider';

/** The user's place in a shared mission as a card shows it; a departing mission (or one only on this phone) has none. */
export type CardShare = { role: 'owner' | 'member'; members: number };

/**
 * The card's share from the list's map: null for a mission only on this phone, one being left, or one with nobody else
 * in it (every subscriber's own uploaded mission has the owner's member row; it isn't shared until someone joins).
 */
export const cardShare = (share: MissionShare | undefined): CardShare | null =>
  share && (share.role === 'owner' || share.role === 'member') && share.members > 1 ? { role: share.role, members: share.members } : null;

/**
 * Whether a mission goes under Missions' Shared filter: someone else is in it (the user owns it or is a member), or the
 * user is leaving it. Personal is the rest: only on this phone, or uploaded with nobody else in it yet.
 */
export const isSharedMission = (share: MissionShare | undefined): boolean =>
  share !== undefined && (share.role === 'departing' || share.role === 'member' || share.members > 1);

/** What a screen reader says after the mission's name: last opened, then whether it runs, then shared, then locked. */
export const cardHint = (lastOpened: boolean, shared: CardShare | null, locked = false, run?: RunState): string | undefined =>
  [lastOpened ? 'Last opened' : null, run ? RUN_TAG[run] : null, shared ? sharedLabel(shared.role, shared.members) : null, locked ? LOCKED_LINE : null]
    .filter(Boolean)
    .join('. ') || undefined;

/**
 * The shared mark on a mission card: a team icon, "Shared · <members>" and the user's role (Owner or Member), so shared
 * missions stand out from those only on this phone. Neutral colors (amber is the last-opened highlight), readable in
 * both themes.
 */
export function SharedTag({ role, members }: CardShare) {
  const { colors } = useTheme();
  return (
    <View
      testID="mission-card-shared"
      accessible
      accessibilityLabel={sharedLabel(role, members)}
      className="flex-row items-center gap-1.5 self-start rounded-md border border-border bg-surface-raised px-2 py-0.5">
      <Icon name="account-group" size={14} color={colors.text} />
      <Text numberOfLines={1} className="font-mono-bold text-[11px] uppercase tracking-[1.5px] text-text">
        {sharedCount(members)}
      </Text>
      <View className="h-3 w-px bg-border" />
      <Text numberOfLines={1} className="font-mono-bold text-[11px] uppercase tracking-[1.5px] text-text-muted">
        {SHARE_ROLE_LABEL[role]}
      </Text>
    </View>
  );
}
