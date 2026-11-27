import { ActivityIndicator, Pressable, Text, View } from 'react-native';

import { useTheme } from '@/theme/ThemeProvider';

/** A form sheet's Cancel and its amber action, side by side (New mission's Cancel / Create). */
export function SheetButtons({ submitLabel, onSubmit, onCancel, busy = false }: { submitLabel: string; onSubmit: () => void; onCancel: () => void; busy?: boolean }) {
  const { colors } = useTheme();
  return (
    <View className="flex-row gap-3">
      <Pressable accessibilityRole="button" onPress={onCancel} className="active:opacity-60 flex-1 items-center rounded-xl border border-border bg-surface-raised py-3">
        <Text className="font-semibold text-text">Cancel</Text>
      </Pressable>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={submitLabel}
        accessibilityState={{ disabled: busy, busy }}
        disabled={busy}
        onPress={onSubmit}
        className="active:opacity-60 flex-1 flex-row items-center justify-center gap-2 rounded-xl bg-accent py-3">
        {busy ? <ActivityIndicator size="small" color={colors['on-accent']} /> : null}
        <Text className="font-bold text-on-accent">{submitLabel}</Text>
      </Pressable>
    </View>
  );
}
