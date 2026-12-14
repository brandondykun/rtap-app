import { useNavigation, useRouter, type Href } from 'expo-router';
import { useState } from 'react';
import { Pressable, Text, View } from 'react-native';

import { FormSheet } from '@/components/ui/FormSheet';
import { Icon, type IconName } from '@/components/ui/Icon';
import { useTheme } from '@/theme/ThemeProvider';

import { JOIN_CHOICE } from './messages';

/**
 * Join a mission, signed in (the empty Missions screen, the Joined group's dashed card or its + Join): scan the host's
 * QR code, or type their mission code, so a device without a working camera can still join. Either opens in the
 * sheet's place, as the ⋯ sheet's do.
 */
export function JoinChoiceSheet() {
  const router = useRouter();
  const navigation = useNavigation();
  const [leaving, setLeaving] = useState(false);
  const open = (to: Href) => {
    if (leaving) return;
    setLeaving(true);
    navigation.setOptions({ animation: 'none' });
    requestAnimationFrame(() => {
      router.back();
      router.push(to);
    });
  };
  return (
    <FormSheet testID="join-choice" title={JOIN_CHOICE.title} onClose={() => router.back()} closeButton>
      <View className="gap-3 pb-2">
        <Text className="text-base text-text-muted">{JOIN_CHOICE.message}</Text>
        <View className="mt-1 gap-3">
          <Choice icon="qrcode-scan" title={JOIN_CHOICE.scan.title} text={JOIN_CHOICE.scan.text} disabled={leaving} onPress={() => open({ pathname: '/scan', params: { want: 'mission' } })} />
          <Choice
            icon="keyboard-outline"
            title={JOIN_CHOICE.type.title}
            text={JOIN_CHOICE.type.text}
            disabled={leaving}
            onPress={() => open({ pathname: '/missions/join-code', params: { from: 'choice' } })}
          />
        </View>
      </View>
    </FormSheet>
  );
}

/** One way in, on Join a mission and Invite someone: its icon, what it is, and a line on how it works. */
export function Choice({ icon, title, text, disabled, onPress }: { icon: IconName; title: string; text: string; disabled: boolean; onPress: () => void }) {
  const { colors } = useTheme();
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={title}
      accessibilityHint={text}
      accessibilityState={{ disabled }}
      disabled={disabled}
      onPress={onPress}
      className="flex-row items-center gap-3 rounded-xl border border-border bg-surface-raised p-3 active:opacity-60">
      <View className="h-11 w-11 items-center justify-center rounded-lg bg-surface">
        <Icon name={icon} size={22} color={colors.accent} />
      </View>
      <View className="flex-1 gap-0.5">
        <Text className="text-base font-bold text-text">{title}</Text>
        <Text className="text-sm text-text-muted">{text}</Text>
      </View>
      <Icon name="chevron-right" size={20} color={colors['text-muted']} />
    </Pressable>
  );
}
