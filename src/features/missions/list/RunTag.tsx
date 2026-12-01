import { Text, View } from 'react-native';

import type { RunState } from '@/features/sharing/mission-run';
import { RUN_TAG } from '@/features/sharing/messages';

/**
 * A mission card's run tag, like the shared mark beside it: RUNNING in green with a filled dot while it shares (live
 * locations, edits reaching the team), else NOT STARTED, ENDED or STOPPED, muted with an empty dot. A mission only on
 * this phone has never been started.
 */
export function RunTag({ state }: { state: RunState }) {
  const running = state === 'running';
  return (
    <View
      testID="mission-card-run"
      accessible
      accessibilityLabel={RUN_TAG[state]}
      className={`flex-row items-center gap-1.5 self-start rounded-md border px-2 py-0.5 ${running ? 'border-success bg-success-subtle' : 'border-border bg-surface-raised'}`}>
      <View className={`h-1.5 w-1.5 rounded-full border ${running ? 'border-success bg-success' : 'border-text-muted'}`} />
      <Text numberOfLines={1} className={`font-mono-bold text-[11px] uppercase tracking-[1.5px] ${running ? 'text-success' : 'text-text-muted'}`}>
        {RUN_TAG[state]}
      </Text>
    </View>
  );
}
