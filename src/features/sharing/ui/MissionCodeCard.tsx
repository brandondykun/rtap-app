import { Text, View } from 'react-native';

import { displayJoinCode } from '../codes';
import { copyMissionCode, shareMissionCode } from '../mission-code-actions';
import { SheetButton } from './QrSheet';

/** A shared mission's join code to read out or send (a card's ⋯ sheet): the code, then Copy and Share. */
export function MissionCodeCard({ mission, code }: { mission: string; code: string }) {
  return (
    <View testID="mission-code-card" className="gap-3 rounded-xl border border-border bg-surface-raised p-3">
      <View className="gap-0.5">
        <Text className="font-mono-bold text-[11px] uppercase tracking-[3px] text-text-muted">Mission code</Text>
        <Text testID="mission-code-card-code" selectable className="font-mono-bold text-2xl tracking-[4px] text-text">
          {displayJoinCode(code)}
        </Text>
      </View>
      <View className="flex-row gap-3">
        <SheetButton label="Copy" icon="content-copy" onPress={() => void copyMissionCode(code)} />
        <SheetButton label="Share" icon="share-variant-outline" onPress={() => void shareMissionCode(mission, code)} />
      </View>
    </View>
  );
}
