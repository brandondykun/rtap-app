import type { ReactNode } from 'react';
import { Text, View } from 'react-native';

/**
 * Uppercase muted label above its content; `trailing` is a short note right-aligned on the label row. `reserveTrailing`
 * keeps the note's (taller) line even while there is no note, so one appearing moves nothing below it. `flush` drops the
 * side padding, for sections inside an `inset` MenuColumns (which supplies it once).
 */
export function MenuSection({
  label,
  trailing,
  reserveTrailing = false,
  flush = false,
  children,
}: {
  label?: string;
  trailing?: ReactNode;
  reserveTrailing?: boolean;
  flush?: boolean;
  children: ReactNode;
}) {
  return (
    <View testID={label ? `menu-section-${label}` : undefined} className={`gap-2 pb-4 ${flush ? '' : 'px-4'}`}>
      {label || trailing || reserveTrailing ? (
        <View className="flex-row items-baseline justify-between">
          {label ? <Text className="text-xs font-semibold uppercase tracking-widest text-text-muted">{label}</Text> : <View />}
          {trailing || reserveTrailing ? (
            <Text testID={label ? `menu-section-${label}-trailing` : undefined} className="font-mono text-sm text-text-muted">
              {trailing || ' '}
            </Text>
          ) : null}
        </View>
      ) : null}
      {children}
    </View>
  );
}
