import type { ReactNode } from 'react';
import { Pressable, ScrollView, Text, useWindowDimensions, View, type StyleProp, type ViewStyle } from 'react-native';

import { Icon } from '@/components/ui/Icon';
import { isLandscape } from '@/features/map/layout';
import { useTheme } from '@/theme/ThemeProvider';

import { HELP_TITLE, NO_MISSIONS_TEXT, NO_MISSIONS_TITLE } from './steps';

type Props = {
  onCreate: () => void;
  /** Signed in, the scanner; signed out, the sheet that says joining needs an account. */
  onJoin: () => void;
  /** How RTAP works (Help). */
  onHelp: () => void;
  /** Above it, scrolling with it (invites, notices). */
  header?: ReactNode;
  /** The screen's side padding, inside the scroll, so its scroll bar runs at the screen's edge. */
  contentStyle?: StyleProp<ViewStyle>;
};

/**
 * Missions with none yet: what a mission is in a line, then the two ways in, Create mission (amber, the main one; it
 * needs no account) and Join a mission, and a link to How RTAP works for the rest. Each next step is told when it comes
 * (the share box over the missions, the join sheet), not all at once here.
 */
export function EmptyMissions({ onCreate, onJoin, onHelp, header, contentStyle }: Props) {
  const { colors } = useTheme();
  const { width, height } = useWindowDimensions();
  // Portrait: a little above the middle (more room under it than over it), where the eye lands; landscape: centred.
  const under = isLandscape(width, height) ? 1 : 1.6;
  return (
    <ScrollView testID="missions-empty" contentContainerStyle={[{ flexGrow: 1, paddingTop: 8, paddingBottom: 32 }, contentStyle]}>
      {header}
      <View testID="missions-empty-top-space" className="flex-1" />
      <View className="w-full max-w-[440px] self-center py-6">
        <View className="items-center gap-2">
          <View className="mb-2 h-14 w-14 items-center justify-center rounded-2xl border border-dashed border-border bg-surface-raised">
            <Icon name="map-outline" size={26} color={colors['text-muted']} />
          </View>
          <Text accessibilityRole="header" className="text-center text-2xl font-bold text-text">
            {NO_MISSIONS_TITLE}
          </Text>
          <Text className="text-center text-base leading-6 text-text-muted">{NO_MISSIONS_TEXT}</Text>
        </View>
        <View className="mt-8 gap-3">
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Create mission"
            onPress={onCreate}
            className="h-12 flex-row items-center justify-center gap-2 rounded-xl bg-accent px-6 active:opacity-60">
            <Icon name="plus" size={22} color={colors['on-accent']} />
            <Text className="text-lg font-bold text-on-accent">Create mission</Text>
          </Pressable>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Join a mission"
            onPress={onJoin}
            className="h-12 flex-row items-center justify-center gap-2 rounded-xl border border-border bg-surface-raised px-6 active:opacity-60">
            <Icon name="account-multiple-outline" size={22} color={colors.text} />
            <Text className="text-lg font-bold text-text">Join a mission</Text>
          </Pressable>
        </View>
        <Pressable
          accessibilityRole="link"
          accessibilityLabel={HELP_TITLE}
          onPress={onHelp}
          hitSlop={8}
          className="mt-6 flex-row items-center justify-center gap-1.5 self-center active:opacity-60">
          <Icon name="help-circle-outline" size={18} color={colors['text-muted']} />
          <Text className="text-base font-semibold text-text-muted">{HELP_TITLE}</Text>
        </Pressable>
      </View>
      <View testID="missions-empty-bottom-space" style={{ flex: under }} />
    </ScrollView>
  );
}
