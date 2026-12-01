import { Text, View } from 'react-native';

import type { Step } from './steps';

/** Numbered steps: an amber number in a ring, the step's title, and a line on what it means. */
export function StepList({ steps, done = [] }: { steps: readonly Step[]; done?: readonly boolean[] }) {
  return (
    <View className="gap-4">
      {steps.map((step, i) => (
        <View key={step.title} testID={`step-${i + 1}`} className="flex-row gap-3" accessible accessibilityLabel={`Step ${i + 1}${done[i] ? ', done' : ''}: ${step.title}. ${step.text}`}>
          <View className={`h-7 w-7 items-center justify-center rounded-full border ${done[i] ? 'border-success bg-success-subtle' : 'border-accent'}`}>
            <Text className={`font-mono-bold text-sm ${done[i] ? 'text-success' : 'text-accent'}`}>{done[i] ? '✓' : i + 1}</Text>
          </View>
          <View className="flex-1 gap-0.5">
            <Text className={`text-base font-semibold ${done[i] ? 'text-text-muted line-through' : 'text-text'}`}>{step.title}</Text>
            <Text className="text-sm leading-5 text-text-muted">{step.text}</Text>
          </View>
        </View>
      ))}
    </View>
  );
}
