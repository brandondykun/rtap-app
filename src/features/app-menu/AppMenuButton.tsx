import { useRouter } from 'expo-router';
import { Pressable } from 'react-native';

import { Icon } from '@/components/ui/Icon';
import { useTheme } from '@/theme/ThemeProvider';

/**
 * ☰ at the top right of the missions: opens the app menu sheet (Account, About). Just the lines, no box; the touch area
 * stays 44 pt, pulled right so the lines line up with the screen's right edge of content.
 */
export function AppMenuButton() {
  const { colors } = useTheme();
  const router = useRouter();
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel="Menu"
      onPress={() => router.push('/menu')}
      className="-mr-2.5 h-11 w-11 items-center justify-center active:opacity-60">
      <Icon name="menu" size={26} color={colors.text} />
    </Pressable>
  );
}
