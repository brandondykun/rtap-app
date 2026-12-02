import { Pressable, Text, View } from 'react-native';

import { Icon } from '@/components/ui/Icon';
import { useTheme } from '@/theme/ThemeProvider';

import { START_SHARING, STOP_SHARING } from '../messages';

/**
 * Start sharing (amber, a play mark) or Stop sharing (red, a stop mark): the one button for both, on a mission's ⋯
 * sheet and on Team. The mark sits in a dark disc. `text` replaces the label while it works (Starting…, Ending…).
 */
export function ShareButton({ kind, text, busy = false, onPress }: { kind: 'start' | 'stop'; text?: string; busy?: boolean; onPress: () => void }) {
  const { colors } = useTheme();
  const start = kind === 'start';
  const label = start ? START_SHARING : STOP_SHARING;
  return (
    <Pressable
      testID={`share-button-${kind}`}
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityState={{ disabled: busy, busy }}
      disabled={busy}
      onPress={onPress}
      className={`h-14 flex-row items-center justify-center gap-3 rounded-xl px-5 active:opacity-60 ${start ? 'bg-accent' : 'bg-danger-strong'} ${busy ? 'opacity-50' : ''}`}>
      <View className="h-8 w-8 items-center justify-center rounded-full bg-on-accent">
        <Icon name={start ? 'play' : 'stop'} size={18} color={start ? colors.accent : colors.danger} />
      </View>
      <Text className={`text-lg font-bold ${start ? 'text-on-accent' : 'text-text'}`}>{text ?? label}</Text>
    </Pressable>
  );
}
