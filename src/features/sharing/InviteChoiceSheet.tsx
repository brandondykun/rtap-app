import { useNavigation, useRouter } from 'expo-router';
import { useState } from 'react';
import { Pressable, Text, View } from 'react-native';

import { FormSheet } from '@/components/ui/FormSheet';
import { Icon, type IconName } from '@/components/ui/Icon';
import { useTheme } from '@/theme/ThemeProvider';

import { INVITE_CHOICE } from './messages';
import { openScanner } from './open-scanner';

/**
 * Team's + Invite: scan a teammate's code, or type their ID in Invite by ID. Either opens in the sheet's place, as Join
 * a mission's choices do.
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
        <Choice icon="qrcode-scan" label="Invite by scanning a code" text={INVITE_CHOICE.scan} disabled={leaving} onPress={() => open(() => openScanner('person', missionId))} />
        <Choice
          icon="keyboard-outline"
          label="Invite by ID"
          text={INVITE_CHOICE.type}
          disabled={leaving}
          onPress={() => open(() => router.push({ pathname: '/team/invite/[missionId]', params: { missionId } }))}
        />
      </View>
    </FormSheet>
  );
}

function Choice({ icon, label, text, disabled, onPress }: { icon: IconName; label: string; text: string; disabled: boolean; onPress: () => void }) {
  const { colors } = useTheme();
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityState={{ disabled }}
      disabled={disabled}
      onPress={onPress}
      className="flex-row items-center gap-3 rounded-xl border border-border bg-surface-raised p-3 active:opacity-60">
      <View className="h-11 w-11 items-center justify-center rounded-lg bg-surface">
        <Icon name={icon} size={22} color={colors.accent} />
      </View>
      <Text className="flex-1 text-base font-bold text-text">{text}</Text>
      <Icon name="chevron-right" size={20} color={colors['text-muted']} />
    </Pressable>
  );
}
