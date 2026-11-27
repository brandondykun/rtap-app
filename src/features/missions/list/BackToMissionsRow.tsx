import { Pressable, Text, View } from 'react-native';
import { map } from 'rxjs';

import { Icon } from '@/components/ui/Icon';
import { useInviteCount } from '@/features/sharing/use-invites';
import { useObservable } from '@/hooks/use-observable';
import { useCommandContext } from '@/lib/db/command-context-provider';
import { useTheme } from '@/theme/ThemeProvider';

import { observeMissionSummaries } from '../repository';

/**
 * Back to missions, at the top of the main menu: leaves the open mission (named in bold) for the Missions list. Waiting
 * invitations badge it, since they wait on that list.
 */
export function BackToMissionsRow({ missionId, onPress }: { missionId: string; onPress: () => void }) {
  const ctx = useCommandContext();
  const { colors } = useTheme();
  const name = useObservable(() => observeMissionSummaries(ctx.db).pipe(map((list) => list.find((m) => m.id === missionId)?.name ?? null)), null, [ctx, missionId]);
  const invites = useInviteCount();
  const hint = name ? `Leave ${name} and pick another` : 'Leave this mission and pick another';
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel="Back to missions"
      accessibilityHint={hint}
      onPress={onPress}
      className="flex-row items-center gap-3 rounded-2xl border border-border bg-surface-raised px-4 py-3 active:opacity-60">
      <Icon name="chevron-left" size={26} color={colors.text} />
      <View className="flex-1">
        <Text className="text-lg font-bold text-text">Back to missions</Text>
        <Text numberOfLines={1} className="text-sm text-text-muted">
          Leave <Text className="font-bold text-text">{name ?? 'this mission'}</Text> and pick another
        </Text>
      </View>
      {invites > 0 ? (
        <View testID="invites-badge" className="h-6 min-w-6 items-center justify-center rounded-full bg-accent px-1.5">
          <Text className="text-sm font-bold text-on-accent">{invites}</Text>
        </View>
      ) : null}
      <Icon name="map-outline" size={22} color={colors['text-muted']} />
    </Pressable>
  );
}
