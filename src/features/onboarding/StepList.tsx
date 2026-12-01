import { Text, View } from 'react-native';

import { plainText, type RichText, type Step } from './steps';

/** A step's line, its bold words brighter. */
export function RichLine({ text, className }: { text: RichText; className: string }) {
  return (
    <Text className={className}>
      {text.map((part, i) =>
        typeof part === 'string' ? (
          part
        ) : (
          <Text key={i} className="font-bold text-text">
            {part.bold}
          </Text>
        ),
      )}
    </Text>
  );
}

/** Numbered steps down a line (Help's how hosting works): each number in a ring, its title, and a line on what it means. */
export function StepList({ steps }: { steps: readonly Step[] }) {
  return (
    <View>
      {steps.map((step, i) => (
        <View key={step.title} testID={`step-${i + 1}`} className="flex-row gap-3" accessible accessibilityLabel={`Step ${i + 1}: ${step.title}. ${plainText(step.text)}`}>
          <View className="w-8 items-center">
            <View className="h-8 w-8 items-center justify-center rounded-full border-2 border-text-muted">
              <Text className="font-mono-bold text-sm text-text">{i + 1}</Text>
            </View>
            {/* The line down to the next step; none under the last. */}
            {i < steps.length - 1 ? <View className="w-0.5 flex-1 bg-border" /> : null}
          </View>
          <View className={`flex-1 gap-0.5 ${i < steps.length - 1 ? 'pb-4' : ''}`}>
            <View className="min-h-8 justify-center">
              <Text className="text-lg font-bold text-text">{step.title}</Text>
            </View>
            <RichLine text={step.text} className="text-base leading-6 text-text-muted" />
          </View>
        </View>
      ))}
    </View>
  );
}
