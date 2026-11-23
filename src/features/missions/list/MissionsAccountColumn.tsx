import { useState, type ReactNode } from 'react';
import { Pressable, ScrollView, Text, View } from 'react-native';
import Animated, { interpolate, useAnimatedStyle, type SharedValue } from 'react-native-reanimated';

import { Icon } from '@/components/ui/Icon';
import { getApiUrl } from '@/lib/api/config';
import { useAccount } from '@/stores/account';
import { useTheme } from '@/theme/ThemeProvider';

import { initials } from '../format';
import { fadeFolded, fadeOpen, useAccountFolded, useToggleAccount } from './account-collapse';
import { PhoneAccountPicker } from './PhoneAccountPicker';
import { AccountButton, Avatar, Brand, displayName, NotSignedInLabel, Profile, SignInButtons, SignInPrompt, StaticNudge, useAccountRoutes, type User } from './account-parts';

/** The folded column's width (points): 12 either side of its 44 pt buttons. */
export const RAIL_WIDTH = 68;
const SIDE = 16;
const PROMPT_BODY = 'Get a callsign your team can see and share missions.';

/** The column's width for a fold `progress` (0 open, 1 folded): the screen's backdrop follows it too. */
export function columnWidth(open: number, p: number): number {
  'worklet';
  return interpolate(p, [0, 1], [open, RAIL_WIDTH]);
}

/**
 * Landscape: who is signed in (or the prompt to sign in) in a column left of the missions. ‹ folds it to a narrow rail,
 * › opens it again: the column narrows while the open layout fades and slides away and the rail fades in, and the
 * missions widen into the room. `progress` comes from the screen, whose backdrop moves with it.
 */
export function MissionsAccountColumn({ width, progress, bottomInset }: { width: number; progress: SharedValue<number>; bottomInset: number }) {
  const available = getApiUrl() !== null;
  const folded = useAccountFolded();
  const column = useAnimatedStyle(() => ({ width: columnWidth(width, progress.get()) }), [width]);
  const open = useAnimatedStyle(() => {
    const p = progress.get();
    return { opacity: fadeOpen(p), transform: [{ translateX: -24 * p }] };
  });
  const rail = useAnimatedStyle(() => {
    const p = progress.get();
    return { opacity: fadeFolded(p), transform: [{ translateX: 12 * (1 - p) }] };
  });
  // The border takes a point; the layers inside fill what is left.
  const inner = { position: 'absolute', top: 0, bottom: 0, left: 0 } as const;
  return (
    <Animated.View testID="missions-account-column" style={column} className="overflow-hidden border-r border-border-subtle">
      <Hideable hidden={folded} style={[inner, { width: width - 1 }, open]}>
        {/* RTAP and ‹ stay put; what is under them scrolls when it needs more room (more accounts, large text). */}
        <View style={{ paddingTop: 8, paddingHorizontal: SIDE }}>
          <ColumnTop />
        </View>
        <ScrollView
          testID="missions-account-scroll"
          style={{ flex: 1 }}
          contentContainerStyle={{ flexGrow: 1, paddingHorizontal: SIDE, paddingBottom: bottomInset + 16 }}
          showsVerticalScrollIndicator={false}>
          <OpenColumn />
        </ScrollView>
      </Hideable>
      {available ? (
        <Hideable hidden={!folded} style={[inner, { width: RAIL_WIDTH - 1 }, rail]}>
          <Rail bottomInset={bottomInset} />
        </Hideable>
      ) : null}
    </Animated.View>
  );
}

/** Out of reach of touch and screen readers while it is the side not showing. */
function Hideable({ hidden, style, children }: { hidden: boolean; style: object; children: ReactNode }) {
  return (
    <Animated.View
      style={style}
      pointerEvents={hidden ? 'none' : 'box-none'}
      accessibilityElementsHidden={hidden}
      importantForAccessibility={hidden ? 'no-hide-descendants' : 'auto'}>
      {children}
    </Animated.View>
  );
}

/** RTAP and ‹ (folds the column): fixed at the top of the open column. */
function ColumnTop() {
  const user = useAccount((s) => s.user);
  const available = getApiUrl() !== null;
  const toggle = useToggleAccount();
  return (
    <View className="min-h-11 flex-row items-center justify-between">
      <Brand />
      {available ? <SquareToggle open label={user ? 'Hide account' : 'Hide sign in'} onPress={toggle} /> : null}
    </View>
  );
}

/** Under RTAP: who is signed in, or NOT SIGNED IN, the picker and the prompt to sign in; it scrolls. */
function OpenColumn() {
  const user = useAccount((s) => s.user);
  const available = getApiUrl() !== null;
  const routes = useAccountRoutes();
  if (!available) return <View testID="missions-account" />;
  if (!user) {
    return (
      <View testID="missions-account" className="flex-1">
        <View className="mt-6 self-start rounded-full border border-border px-3 py-1.5">
          <NotSignedInLabel />
        </View>
        <PhoneAccountPicker className="mt-4" compact />
        <View className="mt-5">
          <SignInPrompt body={PROMPT_BODY} large />
        </View>
        <View className="min-h-6 flex-1" />
        <SignInButtons stacked onSignIn={routes.signIn} onRegister={routes.register} />
      </View>
    );
  }
  return (
    <View testID="missions-account" className="flex-1">
      <View className="mt-6">
        <Profile user={user} stacked onOpen={routes.openAccount} />
      </View>
      <View className="min-h-6 flex-1" />
      <AccountButton onPress={routes.openAccount} />
    </View>
  );
}

/** Folded: › at the top, who it is (or NOT SIGNED IN) up the middle, and Account (or Sign in) at the bottom. */
function Rail({ bottomInset }: { bottomInset: number }) {
  const { colors } = useTheme();
  const user = useAccount((s) => s.user);
  const toggle = useToggleAccount();
  const routes = useAccountRoutes();
  return (
    <View className="flex-1 items-center pt-2" style={{ paddingBottom: bottomInset + 16 }}>
      <View className="min-h-11 justify-center">
        <SquareToggle open={false} label={user ? 'Show account' : 'Show sign in'} onPress={toggle} nudge={!user} />
      </View>
      {user ? <RailIdentity user={user} onPress={toggle} /> : <RailSignedOut onPress={toggle} />}
      {user ? (
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Account"
          onPress={routes.openAccount}
          className="active:opacity-60 mt-4 h-11 w-11 items-center justify-center rounded-xl border border-border">
          <Icon name="account-outline" size={22} color={colors.text} />
        </Pressable>
      ) : (
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Sign in"
          onPress={routes.signIn}
          className="active:opacity-60 mt-4 h-11 w-11 items-center justify-center rounded-xl bg-accent">
          <Icon name="login" size={22} color={colors['on-accent']} />
        </Pressable>
      )}
    </View>
  );
}

function RailIdentity({ user, onPress }: { user: User; onPress: () => void }) {
  const { callsign, name } = displayName(user);
  return (
    <Pressable accessibilityRole="button" accessibilityLabel={`${name}. Show account`} onPress={onPress} className="active:opacity-60 mt-5 flex-1 items-center self-stretch">
      <Avatar text={initials(callsign)} confirmed={user.email_confirmed} size="rail" />
      <Vertical>
        <Text numberOfLines={1} className={callsign ? 'font-mono-bold text-[14px] uppercase tracking-[3px] text-text' : 'text-sm font-bold text-text'}>
          {name}
        </Text>
      </Vertical>
    </Pressable>
  );
}

function RailSignedOut({ onPress }: { onPress: () => void }) {
  return (
    <Pressable accessibilityRole="button" accessibilityLabel="Not signed in. Show sign in" onPress={onPress} className="active:opacity-60 mt-5 flex-1 self-stretch">
      <Vertical>
        <View className="rounded-full border border-border px-3 py-1.5">
          <NotSignedInLabel />
        </View>
      </Vertical>
    </Pressable>
  );
}

/** Turns its content to read bottom to top, centred in the room left in the rail and cut short if it runs out. */
function Vertical({ children }: { children: ReactNode }) {
  const [length, setLength] = useState(0);
  return (
    <View className="mt-4 flex-1 items-center justify-center self-stretch" onLayout={(e) => setLength(e.nativeEvent.layout.height)}>
      <View className="items-center" style={{ width: length || undefined, transform: [{ rotate: '-90deg' }] }}>
        {children}
      </View>
    </View>
  );
}

/** The square ‹ / › that folds the column to the rail and opens it again. */
function SquareToggle({ open, label, onPress, nudge = false }: { open: boolean; label: string; onPress: () => void; nudge?: boolean }) {
  const { colors } = useTheme();
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityState={{ expanded: open }}
      onPress={onPress}
      hitSlop={4}
      className="active:opacity-60 h-10 w-10 items-center justify-center rounded-xl border border-border-subtle bg-surface-raised">
      <Icon name={open ? 'chevron-left' : 'chevron-right'} size={22} color={colors.text} />
      {nudge ? <StaticNudge /> : null}
    </Pressable>
  );
}
