import { Pressable, ScrollView, Text, View } from 'react-native';

import { Icon } from '@/components/ui/Icon';
import { useTheme } from '@/theme/ThemeProvider';

import { StepList } from './StepList';
import { HOST_STEPS, HOST_TITLE, JOIN_TEXT, JOIN_TITLE } from './steps';

/**
 * Missions with none yet: two ways in. Host a mission, in three steps (create one free, start sharing with a plan or an
 * Op Pass, bring the team in), with Create mission; or join someone's, free, with Scan to join (Sign in to join while
 * signed out, since joining needs an account).
 */
export function EmptyMissions({ onCreate, onScan, onSignIn }: { onCreate: () => void; onScan?: () => void; onSignIn: () => void }) {
  const { colors } = useTheme();
  return (
    <ScrollView testID="missions-empty" contentContainerClassName="gap-4 pb-8 pt-2">
      <View className="gap-1">
        <Text className="text-lg font-semibold text-text">No missions yet</Text>
        <Text className="text-sm text-text-muted">{"A mission is a map for one operation or training day. Host your own, or join a team's."}</Text>
      </View>
      <View className="gap-4 rounded-2xl border border-border bg-surface p-4">
        <View className="flex-row items-center gap-2">
          <Icon name="access-point" size={18} color={colors.accent} />
          <Text accessibilityRole="header" className="font-mono-bold text-xs tracking-[3px] text-text">
            {HOST_TITLE.toUpperCase()}
          </Text>
        </View>
        <StepList steps={HOST_STEPS} />
        <Pressable accessibilityRole="button" onPress={onCreate} className="active:opacity-60 h-12 items-center justify-center rounded-xl bg-accent px-6">
          <Text className="font-bold text-on-accent">Create mission</Text>
        </Pressable>
      </View>
      <View className="gap-3 rounded-2xl border border-border bg-surface p-4">
        <View className="flex-row items-center gap-2">
          <Icon name="account-multiple-outline" size={18} color={colors.accent} />
          <Text accessibilityRole="header" className="font-mono-bold text-xs tracking-[3px] text-text">
            {JOIN_TITLE.toUpperCase()}
          </Text>
        </View>
        <Text className="text-sm leading-5 text-text-muted">{JOIN_TEXT}</Text>
        {onScan ? (
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Scan to join"
            onPress={onScan}
            className="active:opacity-60 h-12 flex-row items-center justify-center gap-2 rounded-xl border border-border bg-surface-raised px-6">
            <Icon name="qrcode-scan" size={20} color={colors.text} />
            <Text className="font-bold text-text">Scan to join</Text>
          </Pressable>
        ) : (
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Sign in to join"
            onPress={onSignIn}
            className="active:opacity-60 h-12 items-center justify-center rounded-xl border border-border bg-surface-raised px-6">
            <Text className="font-bold text-text">Sign in to join</Text>
          </Pressable>
        )}
      </View>
    </ScrollView>
  );
}
