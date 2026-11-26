import Ionicons from '@expo/vector-icons/Ionicons';
import { useRouter } from 'expo-router';
import { Pressable, Text, useWindowDimensions, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { isLandscape } from '@/features/map/layout';
import { useTheme } from '@/theme/ThemeProvider';

/** Extra room above the header in landscape, where iOS hides the status bar and the top inset drops to 0. */
export const LANDSCAPE_HEADER_TOP = 12;

/**
 * A full-screen page's own iOS-style header: the title centered, Back on the left. Pages draw it themselves because the
 * native iOS 26 back button flashes light as the page opens. Swipe back (iOS) and the system back (Android) still work;
 * they come from the navigator, not the header. `id` names its test IDs (`<id>-header`, `<id>-back-chevron`).
 */
export function ScreenHeader({ id, title }: { id: string; title: string }) {
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const { width, height } = useWindowDimensions();
  const { colors } = useTheme();
  const headerTop = insets.top + (isLandscape(width, height) ? LANDSCAPE_HEADER_TOP : 0);
  return (
    <View testID={`${id}-header`} className="bg-surface pb-2" style={{ paddingTop: headerTop, paddingLeft: insets.left + 8, paddingRight: insets.right + 8 }}>
      <View className="h-11 flex-row items-center">
        <Text accessibilityRole="header" className="absolute left-0 right-0 text-center text-2xl font-semibold text-text" pointerEvents="none">
          {title}
        </Text>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Back"
          onPress={() => router.back()}
          hitSlop={8}
          className="min-h-11 min-w-11 flex-row items-center pr-2 active:opacity-60">
          {/* Ionicons' chevron is the thin iOS one (the Material chevron is too heavy). */}
          <Ionicons testID={`${id}-back-chevron`} name="chevron-back" size={26} color={colors.text} />
          <Text className="text-2xl text-text">Back</Text>
        </Pressable>
      </View>
    </View>
  );
}
