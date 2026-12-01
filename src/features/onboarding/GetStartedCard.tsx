import { Pressable, Text, View } from 'react-native';

import { Icon } from '@/components/ui/Icon';
import { useTheme } from '@/theme/ThemeProvider';

import { StepList } from './StepList';
import { HOST_STEPS } from './steps';

/** The next step's button: what it does, and its label. */
export type NextStep = { label: string; onPress: () => void } | null;

/**
 * At the top of Missions until a host's first mission is shared with a team (or it's closed): the three steps, each ticked
 * off as it's done (a mission made, sharing started, someone joined), and a button for the next one.
 */
export function GetStartedCard({ done, next, onDismiss }: { done: readonly boolean[]; next: NextStep; onDismiss: () => void }) {
  const { colors } = useTheme();
  const left = done.filter((d) => !d).length;
  return (
    <View testID="get-started" className="mb-2 gap-4 rounded-2xl border border-border bg-surface p-4">
      <View className="flex-row items-center gap-3">
        <Icon name="flag-checkered" size={20} color={colors.accent} />
        <Text accessibilityRole="header" className="flex-1 font-mono-bold text-xs tracking-[3px] text-text">
          {`GET STARTED  ·  ${HOST_STEPS.length - left} OF ${HOST_STEPS.length}`}
        </Text>
        <Pressable accessibilityRole="button" accessibilityLabel="Close Get started" onPress={onDismiss} hitSlop={10} className="active:opacity-60">
          <Icon name="close" size={20} color={colors['text-muted']} />
        </Pressable>
      </View>
      <StepList steps={HOST_STEPS} done={done} />
      {next ? (
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={next.label}
          onPress={next.onPress}
          className="h-11 flex-row items-center justify-center gap-2 rounded-xl bg-accent px-4 active:opacity-60">
          <Text numberOfLines={1} className="font-bold text-on-accent">
            {next.label}
          </Text>
          <Icon name="arrow-right" size={18} color={colors['on-accent']} />
        </Pressable>
      ) : null}
    </View>
  );
}
