import { Pressable, Text, View } from 'react-native';

import { Icon } from '@/components/ui/Icon';
import { useTheme } from '@/theme/ThemeProvider';

/**
 * Over the missions, for someone who hasn't shared one yet: the one next step to share it (Sign in, then See plans), in
 * the notices' sky blue, with its button. Gone once there is nothing left to do, or for good once closed.
 */
export function ShareNudge({ text, action, onPress, onDismiss }: { text: string; action: string; onPress: () => void; onDismiss: () => void }) {
  const { colors } = useTheme();
  return (
    <View testID="share-nudge" className="mb-2 flex-row gap-3 rounded-2xl border border-toast-info-border bg-toast-info p-3">
      <View className="pt-0.5">
        <Icon name="information-outline" size={22} color={colors['toast-info-icon']} />
      </View>
      <View className="flex-1 items-start gap-2">
        <Text className="text-sm font-semibold text-toast-info-text">{text}</Text>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={action}
          onPress={onPress}
          hitSlop={8}
          className="flex-row items-center gap-1.5 active:opacity-60">
          <Text className="text-sm font-bold text-toast-info-icon">{action}</Text>
          <Icon name="arrow-right" size={16} color={colors['toast-info-icon']} />
        </Pressable>
      </View>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel="Close"
        onPress={onDismiss}
        hitSlop={8}
        className="-mr-1 -mt-1 h-10 w-10 items-center justify-center rounded-lg active:opacity-60">
        <Icon name="close" size={20} color={colors['toast-info-text']} />
      </Pressable>
    </View>
  );
}
