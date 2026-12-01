import { useState, type ReactNode } from 'react';
import { Pressable, Text, View } from 'react-native';
import Animated, { useAnimatedStyle, type SharedValue } from 'react-native-reanimated';

import { Icon } from '@/components/ui/Icon';
import { Reveal } from '@/components/ui/Reveal';
import { getApiUrl } from '@/lib/api/config';
import { useAccount } from '@/stores/account';
import { useTheme } from '@/theme/ThemeProvider';

import { AppMenuButton } from '@/features/app-menu/AppMenuButton';

import { initials } from '../format';
import { fadeFolded, fadeOpen, useAccountFolded, useCollapseProgress, useToggleAccount } from './account-collapse';
import { PhoneAccountPicker } from './PhoneAccountPicker';
import { Avatar, Brand, displayName, NotSignedInLabel, Profile, SignInButtons, SignInNudge, SignInPrompt, useAccountRoutes, type User } from './account-parts';

const PROMPT_BODY = 'Get a callsign and share missions with your team.';
const OUT_OF_FLOW = { position: 'absolute', top: 0, left: 0, right: 0 } as const;

/**
 * Portrait: the top of the missions. RTAP (or, signed out, the NOT SIGNED IN pill, top left where the callsign chip goes)
 * and ☰ (the app menu), then who is signed in or the prompt to sign in, then a divider. ⌃ (or the pill) folds that away,
 * leaving one row: the callsign chip and ☰, or the pill and ☰. Remembered between launches. Only RTAP and ☰ when this build has no account server.
 * While `searching`, the top row stays and what is under it (and the divider) folds away, so the field sits near the top.
 */
export function MissionsAccountPanel({ searching = false }: { searching?: boolean }) {
  const user = useAccount((s) => s.user);
  const available = getApiUrl() !== null;
  const folded = useAccountFolded();
  const toggle = useToggleAccount();
  const progress = useCollapseProgress(folded);
  const routes = useAccountRoutes();

  if (!available) {
    return (
      <View testID="missions-account">
        <View className="min-h-11 flex-row items-center justify-between">
          <Brand />
          <AppMenuButton />
        </View>
        <Divider />
      </View>
    );
  }

  if (!user) {
    return (
      <View testID="missions-account">
        {/* The pill sits where the callsign chip does once signed in: top left. */}
        <View className="min-h-11 flex-row items-center justify-between gap-3">
          <SignInPill folded={folded} progress={progress} onPress={toggle} />
          <AppMenuButton />
        </View>
        <Details searching={searching}>
          <Fold folded={folded} progress={progress}>
            <View className="gap-4 pt-4">
              <PhoneAccountPicker />
              <SignInPrompt body={PROMPT_BODY} large={false} />
              <SignInButtons stacked={false} onSignIn={routes.signIn} onRegister={routes.register} />
            </View>
          </Fold>
        </Details>
      </View>
    );
  }

  return (
    <View testID="missions-account">
      <View className="min-h-11 flex-row items-center justify-between gap-3">
        {/* RTAP gives way to the callsign chip as the details fold. */}
        <View className="flex-1 justify-center self-stretch">
          <Swap shown={!folded} progress={progress} fade={fadeOpen}>
            <Brand />
          </Swap>
          <Swap shown={folded} progress={progress} fade={fadeFolded} overlay>
            <CallsignChip user={user} onPress={toggle} />
          </Swap>
        </View>
        <AppMenuButton />
      </View>
      <Details searching={searching}>
        <Fold folded={folded} progress={progress}>
          <View className="pt-4">
            <Profile user={user} stacked={false} onOpen={routes.openAccount} aside={<FoldButton onPress={toggle} />} />
          </View>
        </Fold>
      </Details>
    </View>
  );
}

/** What is under the top row, folded away while searching (the top row stays). */
function Details({ searching, children }: { searching: boolean; children: ReactNode }) {
  // The divider runs edge to edge, past the screen's side padding (Fold's -mx-4): the box reaches out as far, so its
  // clipping (while it folds) doesn't cut the divider's ends.
  return (
    <View className="-mx-4">
      <Reveal testID="missions-account-details" shown={!searching}>
        <View className="px-4">{children}</View>
      </Reveal>
    </View>
  );
}

function Divider() {
  return <View testID="missions-divider" className="-mx-4 mt-6 h-px bg-border-subtle" />;
}

/**
 * Folds its children and the divider under them away: the height closes while they fade and lift a little, and the
 * missions rise into the room. Folded, it is out of reach of touch and screen readers.
 */
function Fold({ folded, progress, children }: { folded: boolean; progress: SharedValue<number>; children: ReactNode }) {
  const [height, setHeight] = useState<number | null>(null);
  // Mounted folded (left folded, or folded in landscape and turned back): the box starts shut, so the content is measured
  // out of the layout from the first frame. Laid out inside a shut box, a phone can measure it as nothing and it would
  // open to nothing.
  const [startedFolded] = useState(folded);
  const style = useAnimatedStyle(() => {
    const p = progress.get();
    // Not measured yet: shut if it started folded, otherwise left to its natural height so it doesn't jump on mount.
    if (height === null) return startedFolded ? { height: 0, opacity: 0 } : {};
    return { height: height * (1 - p), opacity: fadeOpen(p), transform: [{ translateY: -8 * p }] };
  }, [height, startedFolded]);
  return (
    <Animated.View
      testID="account-details"
      style={[{ overflow: 'hidden' }, style]}
      // The divider runs edge to edge, past the screen's side padding.
      className="-mx-4"
      pointerEvents={folded ? 'none' : 'auto'}
      accessibilityElementsHidden={folded}
      importantForAccessibility={folded ? 'no-hide-descendants' : 'auto'}>
      {/*
        Measured at its own height. Once measured (or from the start, when mounted folded) it sits out of the layout, so
        the shrinking box can't squeeze it, and a zero never replaces the height it opens back to.
      */}
      <View
        testID="account-details-content"
        className="px-4"
        style={height === null && !startedFolded ? undefined : OUT_OF_FLOW}
        onLayout={(e) => {
          const next = e.nativeEvent.layout.height;
          if (next > 0) setHeight(next);
        }}>
        {children}
        <Divider />
      </View>
    </Animated.View>
  );
}

/** One side of a crossfade in the same spot; `overlay` sits over the other, from the left edge. */
function Swap({ shown, progress, fade, overlay = false, children }: { shown: boolean; progress: SharedValue<number>; fade: (p: number) => number; overlay?: boolean; children: ReactNode }) {
  const style = useAnimatedStyle(() => {
    const o = fade(progress.get());
    return { opacity: o, transform: [{ scale: 0.96 + 0.04 * o }] };
  });
  return (
    <Animated.View
      style={[style, { transformOrigin: 'left' }]}
      className={overlay ? 'absolute inset-0 items-start justify-center' : 'justify-center'}
      pointerEvents={shown ? 'box-none' : 'none'}
      accessibilityElementsHidden={!shown}
      importantForAccessibility={shown ? 'auto' : 'no-hide-descendants'}>
      {children}
    </Animated.View>
  );
}

/** ⌃ beside the profile: folds the details away. */
function FoldButton({ onPress }: { onPress: () => void }) {
  const { colors } = useTheme();
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel="Hide account"
      accessibilityState={{ expanded: true }}
      onPress={onPress}
      hitSlop={6}
      className="active:opacity-60 h-10 w-10 items-center justify-center rounded-full border border-border">
      <Icon name="chevron-up" size={20} color={colors.text} />
    </Pressable>
  );
}

/** Folded, signed in: the avatar and callsign in a pill with ⌄; it opens the details again. */
function CallsignChip({ user, onPress }: { user: User; onPress: () => void }) {
  const { colors } = useTheme();
  const { callsign, name } = displayName(user);
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={`${name}. Show account`}
      accessibilityState={{ expanded: false }}
      onPress={onPress}
      // 36 pt tall around the 26 pt avatar with 4 pt of room inside the 1 pt border, all round: the avatar sits concentric
      // with the pill's rounded end, the same gap left, top and bottom.
      className="active:opacity-60 h-[36px] max-w-full flex-row items-center gap-2 rounded-full border border-border bg-surface pl-[4px] pr-2.5">
      <Avatar text={initials(callsign)} confirmed={user.email_confirmed} size="chip" />
      <Text numberOfLines={1} className={`shrink ${callsign ? 'font-mono-bold text-[14px] uppercase tracking-[2px]' : 'text-sm font-bold'} text-text`}>
        {name}
      </Text>
      <View className="h-5 w-px bg-border" />
      <Icon name="chevron-down" size={18} color={colors['text-muted']} />
    </Pressable>
  );
}

/** Signed out: NOT SIGNED IN with a chevron that turns as the prompt folds and opens; an amber dot while it is folded. */
function SignInPill({ folded, progress, onPress }: { folded: boolean; progress: SharedValue<number>; onPress: () => void }) {
  const { colors } = useTheme();
  const chevron = useAnimatedStyle(() => ({ transform: [{ rotate: `${180 * progress.get()}deg` }] }));
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={`Not signed in. ${folded ? 'Show' : 'Hide'} sign in`}
      accessibilityState={{ expanded: !folded }}
      onPress={onPress}
      hitSlop={6}
      className="active:opacity-60 h-9 flex-row items-center gap-2.5 rounded-full border border-border pl-3 pr-2">
      <NotSignedInLabel />
      <View className="h-4 w-px bg-border" />
      <Animated.View style={chevron}>
        <Icon name="chevron-up" size={18} color={colors.text} />
      </Animated.View>
      <SignInNudge progress={progress} />
    </Pressable>
  );
}
