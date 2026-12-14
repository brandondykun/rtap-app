import { useNavigation, useRouter } from 'expo-router';
import { useState } from 'react';
import { Text, View } from 'react-native';

import { FormSheet } from '@/components/ui/FormSheet';

import { Choice } from './JoinChoiceSheet';
import { INVITE_CHOICE } from './messages';
import { openScanner } from './open-scanner';

/**
 * Team's + Invite, laid out like Join a mission: a line on how inviting works, then scan a teammate's code or type their
 * public ID in Invite by ID. Either opens in the sheet's place.
 */
export function InviteChoiceSheet({ missionId }: { missionId: string }) {
  const router = useRouter();
  const navigation = useNavigation();
  const [leaving, setLeaving] = useState(false);
  const open = (go: () => void) => {
    if (leaving) return;
    setLeaving(true);
    navigation.setOptions({ animation: 'none' });
    requestAnimationFrame(() => {
      router.back();
      go();
    });
  };
  return (
    <FormSheet testID="invite-choice" title={INVITE_CHOICE.title} onClose={() => router.back()} closeButton>
      <View className="gap-3 pb-2">
        <Text className="text-base text-text-muted">{INVITE_CHOICE.message}</Text>
        <View className="mt-1 gap-3">
          <Choice
            icon="qrcode-scan"
            title={INVITE_CHOICE.scan.title}
            text={INVITE_CHOICE.scan.text}
            disabled={leaving}
            onPress={() => open(() => openScanner('person', missionId))}
          />
          <Choice
            icon="keyboard-outline"
            title={INVITE_CHOICE.type.title}
            text={INVITE_CHOICE.type.text}
            disabled={leaving}
            onPress={() => open(() => router.push({ pathname: '/team/invite/[missionId]', params: { missionId } }))}
          />
        </View>
      </View>
    </FormSheet>
  );
}
