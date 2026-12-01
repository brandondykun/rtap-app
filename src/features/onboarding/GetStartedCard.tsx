import { Pressable, Text, View } from 'react-native';

import { Icon, type IconName } from '@/components/ui/Icon';
import { useTheme } from '@/theme/ThemeProvider';

import { StepList } from './StepList';
import { GET_STARTED_STEPS } from './steps';

/** The next step's button: its icon, its label, and what it does. */
export type NextStep = { label: string; icon: IconName; onPress: () => void } | null;

/**
 * At the top of Missions until a host's first mission is shared with a team (or it's closed): how far along (2 OF 3, and
 * a bar per step: green done, amber next), the steps, each ticked off as it's done (a mission made, sharing started,
 * someone joined), and a button for the next one.
 */
export function GetStartedCard({ done, next, onDismiss }: { done: readonly boolean[]; next: NextStep; onDismiss: () => void }) {
  const { colors } = useTheme();
  const total = GET_STARTED_STEPS.length;
  const doneCount = done.filter(Boolean).length;
  const current = done.findIndex((d) => !d);
  return (
    <View testID="get-started" className="mb-2 gap-4 rounded-2xl border border-border bg-surface p-4">
      <View className="flex-row items-center gap-3">
        <Icon name="access-point" size={22} color={colors.accent} />
        <Text accessibilityRole="header" accessibilityLabel={`Get started, ${doneCount} of ${total} done`} className="flex-1 font-mono-bold text-xs tracking-[3px] text-text">
          GET STARTED
          <Text className="text-text-muted">{`  ·  ${doneCount} OF ${total}`}</Text>
        </Text>
        <Pressable accessibilityRole="button" accessibilityLabel="Close Get started" onPress={onDismiss} hitSlop={10} className="active:opacity-60">
          <Icon name="close" size={22} color={colors['text-muted']} />
        </Pressable>
      </View>
      <View testID="get-started-progress" className="flex-row gap-1" accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
        {GET_STARTED_STEPS.map((step, i) => (
          <View key={step.title} className={`h-1 flex-1 rounded-full ${done[i] ? 'bg-success' : i === current ? 'bg-accent' : 'bg-border'}`} />
        ))}
      </View>
      <StepList steps={GET_STARTED_STEPS} done={done} />
      {next ? (
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={next.label}
          onPress={next.onPress}
          className="h-12 flex-row items-center justify-center gap-2 rounded-xl bg-accent px-4 active:opacity-60">
          <Icon name={next.icon} size={22} color={colors['on-accent']} />
          <Text numberOfLines={1} className="shrink text-lg font-bold text-on-accent">
            {next.label}
          </Text>
        </Pressable>
      ) : null}
    </View>
  );
}
