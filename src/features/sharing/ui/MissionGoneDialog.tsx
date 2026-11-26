import { Modal, Pressable, Text, View } from 'react-native';

import { GO_TO_MISSIONS, missionGoneText, OPEN_MY_COPY } from '../messages';
import type { MissionGone } from '../mission-gone';

/**
 * Over the map of a mission that has gone: what happened (never who did it) and where to go. Open my copy (amber, when a
 * copy is on the phone) or Go to Missions; there's no staying on a mission that's no longer yours, so no Cancel, and
 * the system back goes to Missions.
 */
export function MissionGoneDialog({ gone, onOpenCopy, onMissions }: { gone: MissionGone | null; onOpenCopy: () => void; onMissions: () => void }) {
  const text = gone ? missionGoneText(gone.reason, gone.name, gone.copyId !== null) : null;
  return (
    <Modal visible={gone !== null} transparent animationType="fade" onRequestClose={onMissions} supportedOrientations={['portrait', 'landscape']}>
      <View className="flex-1 items-center justify-center bg-surface-chrome px-6">
        <View testID="mission-gone" accessibilityViewIsModal className="w-full max-w-sm gap-3 rounded-2xl border border-border bg-surface-raised p-5">
          <Text accessibilityRole="header" className="text-lg font-bold text-text">
            {text?.title}
          </Text>
          <Text className="text-base text-text-muted">{text?.message}</Text>
          <View className="mt-2 gap-3">
            {gone?.copyId ? (
              <Pressable accessibilityRole="button" accessibilityLabel={OPEN_MY_COPY} onPress={onOpenCopy} className="items-center rounded-xl bg-accent px-4 py-3 active:opacity-60">
                <Text className="font-bold text-on-accent">{OPEN_MY_COPY}</Text>
              </Pressable>
            ) : null}
            <Pressable
              accessibilityRole="button"
              accessibilityLabel={GO_TO_MISSIONS}
              onPress={onMissions}
              className="items-center rounded-xl border border-border bg-surface px-4 py-3 active:opacity-60">
              <Text className="font-semibold text-text">{GO_TO_MISSIONS}</Text>
            </Pressable>
          </View>
        </View>
      </View>
    </Modal>
  );
}
