import { useNavigation, useRouter, type Href } from 'expo-router';
import { useState } from 'react';
import { Pressable, Text, View } from 'react-native';

import { FormSheet } from '@/components/ui/FormSheet';
import { Icon } from '@/components/ui/Icon';
import { SheetPoints } from '@/components/ui/SheetPoints';
import { useTheme } from '@/theme/ThemeProvider';

import { HELP_TITLE, JOIN_SIGN_IN } from './steps';

/**
 * Join a mission while signed out (the empty Missions screen, the Joined group's dashed card or its + Join): joining
 * needs an account, free, with Sign in → (where one can be made too) and How RTAP works. Either opens in the sheet's
 * place, as the ⋯ sheet's do.
 */
export function JoinSignInSheet() {
  const router = useRouter();
  const navigation = useNavigation();
  const { colors } = useTheme();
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
    <FormSheet testID="join-sign-in" title={JOIN_SIGN_IN.title} onClose={() => router.back()} closeButton>
      <View className="gap-3 pb-2">
        <SheetPoints points={JOIN_SIGN_IN.points} />
        <View className="mt-2 gap-3">
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={JOIN_SIGN_IN.confirm}
            accessibilityState={{ disabled: leaving }}
            disabled={leaving}
            onPress={() => open({ pathname: '/account/sign-in', params: { from: 'menu' } })}
            className="flex-row items-center justify-center gap-2 rounded-xl bg-accent px-4 py-3 active:opacity-60">
            <Text className="font-bold text-on-accent">{JOIN_SIGN_IN.confirm}</Text>
            <Icon name="arrow-right" size={18} color={colors['on-accent']} />
          </Pressable>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={HELP_TITLE}
            accessibilityState={{ disabled: leaving }}
            disabled={leaving}
            onPress={() => open('/help')}
            className="flex-row items-center justify-center gap-2 rounded-xl border border-border bg-surface px-4 py-3 active:opacity-60">
            <Text className="font-bold text-text">{HELP_TITLE}</Text>
          </Pressable>
        </View>
      </View>
    </FormSheet>
  );
}
