import { Pressable, Text, View } from 'react-native';

import { Icon, type IconName } from '@/components/ui/Icon';
import { useTheme } from '@/theme/ThemeProvider';

import { displayJoinCode } from '../codes';
import { copyMissionCode, shareMissionCode } from '../mission-code-actions';

/**
 * A shared mission's join code to read out or send (a card's ⋯ sheet): MISSION CODE over the code, with Copy and Share
 * as square buttons beside it, in a group like the sheet's rows.
 */
export function MissionCodeCard({ mission, code }: { mission: string; code: string }) {
  return (
    <View testID="mission-code-card" className="flex-row items-center gap-3 rounded-2xl border border-border bg-surface-sunken p-4">
      <View className="flex-1 gap-0.5">
        <Text className="font-mono-bold text-[11px] uppercase tracking-[3px] text-text-muted">Mission code</Text>
        <Text testID="mission-code-card-code" selectable numberOfLines={1} className="font-mono-bold text-2xl tracking-[3px] text-text">
          {displayJoinCode(code)}
        </Text>
      </View>
      <SquareButton label="Copy" icon="content-copy" onPress={() => void copyMissionCode(code)} />
      <SquareButton label="Share" icon="share-variant-outline" onPress={() => void shareMissionCode(mission, code)} />
    </View>
  );
}

function SquareButton({ label, icon, onPress }: { label: string; icon: IconName; onPress: () => void }) {
  const { colors } = useTheme();
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      onPress={onPress}
      hitSlop={4}
      className="h-11 w-11 items-center justify-center rounded-xl border border-border bg-surface-raised active:opacity-60">
      <Icon name={icon} size={20} color={colors.text} />
    </Pressable>
  );
}
