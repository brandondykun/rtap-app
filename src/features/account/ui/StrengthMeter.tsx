import { Text, View } from 'react-native';

import type { Strength } from '@/features/account/password/strength';

const SEGMENTS = [0, 1, 2, 3] as const;

/**
 * How strong a new password is, by the server's own rules: four segments, one lit per level, and its label (Good). Amber
 * while the password would be accepted, red (with why) when it would not. It spans the width under the field, the
 * reason under it, in both orientations: inside the field it left too little room for the password.
 */
export function StrengthMeter({ strength }: { strength: Strength }) {
  const lit = strength.allowed ? 'bg-accent' : 'bg-danger';
  const tone = strength.allowed ? 'text-accent' : 'text-danger';
  const a11yLabel = `Password strength: ${strength.label}${strength.reason ? `. ${strength.reason}` : ''}`;
  const bars = SEGMENTS.map((i) => (
    <View key={i} testID={`strength-segment-${i}`} className={`h-1 flex-1 rounded-full ${i < strength.level ? lit : 'bg-border-subtle'}`} />
  ));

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
