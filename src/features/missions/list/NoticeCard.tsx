import { Pressable, Text, View } from 'react-native';

import { Icon } from '@/components/ui/Icon';
import { useTheme } from '@/theme/ThemeProvider';

/** A sharing notice at the top of Missions (a shared mission this phone no longer has, and why), until dismissed. */
export function NoticeCard({ text, onDismiss }: { text: string; onDismiss: () => void }) {
  const { colors } = useTheme();
  return (
    <View testID="notice-card" className="flex-row items-center gap-3 rounded-2xl border border-border-subtle bg-surface p-3">
      <Icon name="information-outline" size={22} color={colors['text-muted']} />
      <Text className="flex-1 text-sm text-text">{text}</Text>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={`Dismiss: ${text}`}
        onPress={onDismiss}
        hitSlop={8}
        className="h-10 w-10 items-center justify-center rounded-lg active:opacity-60">
        <Icon name="close" size={20} color={colors['text-muted']} />
      </Pressable>
    </View>
  );
}
