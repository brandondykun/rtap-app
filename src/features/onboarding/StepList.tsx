import { Text, View } from 'react-native';

import { Icon } from '@/components/ui/Icon';
import { useTheme } from '@/theme/ThemeProvider';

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

/**
 * Numbered steps down a line: each number in a ring, its title, and a line on what it means. With `done` (Get started),
 * done steps are a green ring with a tick and only their title, muted; the next one is amber, in bold, with its line.
 */
export function StepList({ steps, done }: { steps: readonly Step[]; done?: readonly boolean[] }) {
  const { colors } = useTheme();
  const current = done ? done.findIndex((d) => !d) : -1;
  return (
    <View>
      {steps.map((step, i) => {
        const isDone = done?.[i] ?? false;
        const isCurrent = i === current;
        const showText = !done || isCurrent;
        const ring = isDone ? 'border-success' : isCurrent ? 'border-accent' : 'border-text-muted';
        return (
          <View
            key={step.title}
            testID={`step-${i + 1}`}
            className="flex-row gap-3"
            accessible
            accessibilityLabel={`Step ${i + 1}${isDone ? ', done' : ''}: ${step.title}. ${plainText(step.text)}`}>
            <View className="w-8 items-center">
              <View className={`h-8 w-8 items-center justify-center rounded-full border-2 ${ring}`}>
                {isDone ? (
                  <Icon name="check" size={16} color={colors.success} />
                ) : (
                  <Text className={`font-mono-bold text-sm ${isCurrent ? 'text-accent' : 'text-text'}`}>{i + 1}</Text>
                )}
              </View>
              {/* The line down to the next step; none under the last. */}
              {i < steps.length - 1 ? <View className="w-0.5 flex-1 bg-border" /> : null}
            </View>
            <View className={`flex-1 gap-0.5 ${i < steps.length - 1 ? 'pb-4' : ''} ${showText ? '' : 'justify-center'}`}>
              <View className="min-h-8 justify-center">
                <Text className={`text-lg ${isDone ? 'text-text-muted' : 'font-bold text-text'}`}>{step.title}</Text>
              </View>
              {showText ? <RichLine text={step.text} className="text-base leading-6 text-text-muted" /> : null}
            </View>
          </View>
        );
      })}
    </View>
  );
}
