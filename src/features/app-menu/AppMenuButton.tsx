import { useRouter } from 'expo-router';
import { Pressable } from 'react-native';

import { Icon } from '@/components/ui/Icon';
import { useTheme } from '@/theme/ThemeProvider';

/** ☰ at the top right of the missions: opens the app menu sheet (Account, About). Same square as Search and Scan. */
export function AppMenuButton() {
  const { colors } = useTheme();
  const router = useRouter();
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel="Menu"
      onPress={() => router.push('/menu')}
      className="h-11 w-11 items-center justify-center rounded-xl border border-border bg-surface-raised active:opacity-60">
      <Icon name="menu" size={24} color={colors.text} />
    </Pressable>
  );
}
