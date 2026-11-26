import { Pressable, Text, View } from 'react-native';

import { Icon } from '@/components/ui/Icon';
import { useTheme } from '@/theme/ThemeProvider';

/**
 * A sharing notice at the top of Missions (a shared mission this phone no longer has, and why), until dismissed. In the
 * info toast's sky blue, so it reads as news like the toast does rather than blending into the list.
 */
export function NoticeCard({ text, onDismiss }: { text: string; onDismiss: () => void }) {
  const { colors } = useTheme();
  return (
    <View testID="notice-card" className="flex-row items-center gap-3 rounded-2xl border border-toast-info-border bg-toast-info p-3">
      <Icon name="information-outline" size={22} color={colors['toast-info-icon']} />
      <Text className="flex-1 text-sm font-semibold text-toast-info-text">{text}</Text>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={`Dismiss: ${text}`}
        onPress={onDismiss}
        hitSlop={8}
        className="h-10 w-10 items-center justify-center rounded-lg active:opacity-60">
        <Icon name="close" size={20} color={colors['toast-info-text']} />
      </Pressable>
    </View>
  );
}
