import { Pressable, Text, View } from 'react-native';

import { Icon, type IconName } from '@/components/ui/Icon';
import { useTheme } from '@/theme/ThemeProvider';

/**
 * An empty Hosting or Joined group's one item: a dashed outline where its missions would be, saying the next step to get
 * one into it (Join a mission; Sign in, See plans, Start sharing or Create mission to host), all of it one button.
 */
export function EmptyGroupCard({ testID, icon, title, text, action, onPress }: { testID: string; icon: IconName; title: string; text: string; action: string; onPress: () => void }) {
  const { colors } = useTheme();
  return (
    <Pressable
      testID={testID}
      accessibilityRole="button"
      accessibilityLabel={`${title}. ${text}`}
      accessibilityHint={action}
      onPress={onPress}
      className="flex-row items-center gap-3 rounded-2xl border border-dashed border-border bg-surface/60 p-3 active:opacity-60">
      <View className="h-11 w-11 items-center justify-center rounded-xl bg-surface-raised">
        <Icon name={icon} size={22} color={colors.accent} />
      </View>
      <View className="flex-1 gap-0.5">
        <Text className="text-base font-bold text-text">{title}</Text>
        <Text className="text-sm text-text-muted">{text}</Text>
      </View>
      <View className="flex-row items-center gap-1">
        <Text className="text-sm font-bold text-accent">{action}</Text>
        <Icon name="arrow-right" size={16} color={colors.accent} />
      </View>
    </Pressable>
  );
}
