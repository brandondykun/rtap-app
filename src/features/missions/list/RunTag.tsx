import { Text, View } from 'react-native';

import { Icon } from '@/components/ui/Icon';
import type { RunState } from '@/features/sharing/mission-run';
import { PLACE_TAG, RUN_TAG, type MissionPlace } from '@/features/sharing/messages';
import { useTheme } from '@/theme/ThemeProvider';

const LOOK: Record<RunState, { box: string; text: string }> = {
  running: { box: 'border-success bg-success-subtle', text: 'text-success' },
  // Stopped on its own (unused for a day, or the host's cover ran out): red, so it's seen.
  stopped: { box: 'border-danger bg-danger-subtle', text: 'text-danger' },
  ended: { box: 'border-border bg-surface-raised', text: 'text-text-muted' },
  not_started: { box: 'border-border bg-surface-raised', text: 'text-text-muted' },
};

/**
 * A shared mission card's run tag: RUNNING in green with a dot while it shares (live locations, edits reaching the
 * team), STOPPED in red with a pause mark, ENDED muted with a square, NOT STARTED muted with an empty dot. `inline`: in a
 * row that centres its items (Team's status line), not pinned to the top as on a card.
 */
export function RunTag({ state, inline = false }: { state: RunState; inline?: boolean }) {
  const { colors } = useTheme();
  const look = LOOK[state];
  return (
    <View
      testID="mission-card-run"
      accessible
      accessibilityLabel={RUN_TAG[state]}
      className={`flex-row items-center gap-1.5 rounded-md border px-2 py-0.5 ${inline ? '' : 'self-start'} ${look.box}`}>
      {state === 'running' ? <View className="h-1.5 w-1.5 rounded-full bg-success" /> : null}
      {state === 'stopped' ? <Icon name="pause" size={12} color={colors.danger} /> : null}
      {state === 'ended' ? <View className="h-1.5 w-1.5 rounded-[1px] bg-text-muted" /> : null}
      {state === 'not_started' ? <View className="h-1.5 w-1.5 rounded-full border border-text-muted" /> : null}
      <Text numberOfLines={1} className={`font-mono-bold text-[11px] uppercase tracking-[1.5px] ${look.text}`}>
        {RUN_TAG[state]}
      </Text>
    </View>
  );
}

/** A personal mission card's tag, muted like NOT STARTED: SYNCED with a cloud (on all your devices) or ON DEVICE. */
export function PlaceTag({ place, inline = false }: { place: MissionPlace; inline?: boolean }) {
  const { colors } = useTheme();
  const look = LOOK.not_started;
  return (
    <View
      testID="mission-card-place"
      accessible
      accessibilityLabel={PLACE_TAG[place]}
      className={`flex-row items-center gap-1 rounded-md border px-2 py-0.5 ${inline ? '' : 'self-start'} ${look.box}`}>
      <Icon name={place === 'synced' ? 'cloud-check-outline' : 'cellphone'} size={12} color={colors['text-muted']} />
      <Text numberOfLines={1} className={`font-mono-bold text-[11px] uppercase tracking-[1.5px] ${look.text}`}>
        {PLACE_TAG[place]}
      </Text>
    </View>
  );
}
