import { Text, useWindowDimensions, View } from 'react-native';

import type { Strength } from '@/features/account/password/strength';
import { isLandscape } from '@/features/map/layout';

const SEGMENTS = [0, 1, 2, 3] as const;

/**
 * How strong a new password is, by the server's own rules: four segments, one lit per level, and its label (Good). Amber
 * while the password would be accepted, red (with why) when it would not. In portrait it spans the width under the
 * field, the reason under it; in landscape it is compact, to sit inside the field (AuthField's `trailing`) as in the
 * design, and the screen shows the reason.
 */
export function StrengthMeter({ strength }: { strength: Strength }) {
  const { width, height } = useWindowDimensions();
  const compact = isLandscape(width, height);
  const lit = strength.allowed ? 'bg-accent' : 'bg-danger';
  const tone = strength.allowed ? 'text-accent' : 'text-danger';
  const a11yLabel = `Password strength: ${strength.label}${strength.reason ? `. ${strength.reason}` : ''}`;
  const bars = SEGMENTS.map((i) => (
    <View key={i} testID={`strength-segment-${i}`} className={`h-1 rounded-full ${compact ? 'w-6' : 'flex-1'} ${i < strength.level ? lit : 'bg-border-subtle'}`} />
  ));

  if (compact) {
    return (
      <View testID="strength-meter" accessible accessibilityLabel={a11yLabel} pointerEvents="none" className="flex-row items-center gap-3">
        <View className="flex-row gap-1.5">{bars}</View>
        <Text className={`font-mono text-sm ${tone}`}>{strength.label}</Text>
      </View>
    );
  }
  return (
    <View testID="strength-meter" accessible accessibilityLabel={a11yLabel} className="w-full gap-1">
      <View className="flex-row items-center gap-3">
        <View className="flex-1 flex-row gap-1.5">{bars}</View>
        <Text className={`font-mono text-sm ${tone}`}>{strength.label}</Text>
      </View>
      {strength.reason ? <Text className="font-mono text-sm text-danger">{strength.reason}</Text> : null}
    </View>
  );
}
