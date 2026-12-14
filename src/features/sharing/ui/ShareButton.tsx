import { Pressable, Text, View } from 'react-native';

import { Icon } from '@/components/ui/Icon';
import { useTheme } from '@/theme/ThemeProvider';

import { START_SHARING, END_SHARING } from '../messages';

/**
 * Start sharing (amber, a play mark) or End sharing (red, a white stop mark): the one button for both, on a mission's ⋯
 * sheet and on Team. The mark sits in a dark disc. `text` replaces the label while it works (Starting…, Ending…).
 * `compact`: as tall as Team's other buttons (See plans), for a row beside one.
 */
export function ShareButton({ kind, text, busy = false, compact = false, onPress }: { kind: 'start' | 'stop'; text?: string; busy?: boolean; compact?: boolean; onPress: () => void }) {
  const { colors } = useTheme();
  const start = kind === 'start';
  const label = start ? START_SHARING : END_SHARING;
  return (
    <Pressable
      testID={`share-button-${kind}`}
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityState={{ disabled: busy, busy }}
      disabled={busy}
      onPress={onPress}
      className={`${compact ? 'h-12 px-4' : 'h-14 px-5'} flex-row items-center justify-center gap-3 rounded-xl active:opacity-60 ${start ? 'bg-accent' : 'bg-danger-strong'} ${busy ? 'opacity-50' : ''}`}>
      <View className={`${compact ? 'h-7 w-7' : 'h-8 w-8'} items-center justify-center rounded-full bg-on-accent`}>
        <Icon name={start ? 'play' : 'stop'} size={compact ? 16 : 18} color={start ? colors.accent : colors.text} />
      </View>
      <Text className={`text-lg font-bold ${start ? 'text-on-accent' : 'text-text'}`}>{text ?? label}</Text>
    </Pressable>
  );
}
