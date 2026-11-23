import * as Clipboard from 'expo-clipboard';
import { useRouter } from 'expo-router';
import { useEffect, useRef, useState, type ReactNode } from 'react';
import { Pressable, Text, View } from 'react-native';
import Animated, { Easing, ReduceMotion, useAnimatedStyle, useSharedValue, withTiming } from 'react-native-reanimated';

import { Icon } from '@/components/ui/Icon';
import type { components } from '@/lib/api/schema';
import { getApiUrl } from '@/lib/api/config';
import { useAccount } from '@/stores/account';
import { useTheme } from '@/theme/ThemeProvider';

import { initials } from '../format';

type User = components['schemas']['User'];

const COPIED_MS = 2000;
// Sizes from the design (points, not the rem scale): the avatar and the callsign, a step smaller in the narrow landscape column.
const AVATAR_PORTRAIT = 'h-[60px] w-[60px]';
const AVATAR_LANDSCAPE = 'h-[52px] w-[52px]';
const CALLSIGN_PORTRAIT = 'text-[24px] leading-[30px] tracking-[1.5px]';
const CALLSIGN_LANDSCAPE = 'text-[20px] leading-[26px] tracking-[1px]';
const PROMPT_TITLE = 'Sign in to join your team';
const PROMPT_PORTRAIT = 'Get a callsign and share missions with your team.';
const PROMPT_LANDSCAPE = 'Get a callsign your team can see and share missions. Missions on this phone stay put.';
/** Space kept between RTAP and the pill or Account beside it. */
const BRAND_GAP = 12;
/** How long the prompt takes to fold away or open again. */
const COLLAPSE_MS = 220;
// Opened from here, the account screens close back to the missions when done.
const SIGN_IN = { pathname: '/account/sign-in', params: { from: 'menu' } } as const;
const REGISTER = { pathname: '/account/register', params: { from: 'menu' } } as const;

/**
 * The top of the missions: RTAP, then who is signed in (initials, callsign, email, public ID, and Account) or, signed
 * out, NOT SIGNED IN with a prompt to sign in or create an account. Only RTAP when this build has no account server.
 * Portrait lays the avatar beside the text; landscape (the left column) stacks everything, buttons at the bottom.
 * `collapsed` (portrait, signed out, while the missions are scrolled) folds the prompt away, leaving the pill.
 */
export function MissionsAccountPanel({ landscape, collapsed = false }: { landscape: boolean; collapsed?: boolean }) {
  const router = useRouter();
  const user = useAccount((s) => s.user);
  const available = getApiUrl() !== null;
  const openAccount = () => router.push('/account');
  const signIn = () => router.push(SIGN_IN);
  // Create account always sits over Sign in: its finish steps count the screens under it.
  const register = () => {
    router.push(SIGN_IN);
    router.push(REGISTER);
  };

  const corner = !available || landscape ? null : user ? <AccountButton compact onPress={openAccount} /> : <NotSignedInPill onPress={signIn} />;
  const brand = <BrandRow corner={corner} />;
  if (!available) return <View testID="missions-account">{brand}</View>;

  if (!user) {
    const prompt = <SignInPrompt landscape={landscape} />;
    const buttons = <SignInButtons landscape={landscape} onSignIn={signIn} onRegister={register} />;
    if (landscape) {
      return (
        <View testID="missions-account" className="flex-1">
          {brand}
          <View className="mt-6 self-start">
            <NotSignedInPill onPress={signIn} />
          </View>
          <View className="mt-5">{prompt}</View>
          <View className="min-h-6 flex-1" />
          {buttons}
        </View>
      );
    }
    return (
      <View testID="missions-account">
        {brand}
        <Collapsible collapsed={collapsed}>
          <View className="gap-4 pt-4">
            {prompt}
            {buttons}
          </View>
        </Collapsible>
      </View>
    );
  }

  const profile = <SignedIn user={user} landscape={landscape} onOpen={openAccount} />;
  if (landscape) {
    return (
      <View testID="missions-account" className="flex-1 gap-6">
        {brand}
        {profile}
        <View className="min-h-6 flex-1" />
        <AccountButton onPress={openAccount} />
      </View>
    );
  }
  return (
    <View testID="missions-account" className="gap-6">
      {brand}
      {profile}
    </View>
  );
}

/**
 * RTAP centred, with the pill or Account on the right. When that would run into RTAP (a narrow phone or large text),
 * RTAP moves to the left edge instead, so the row never grows taller.
 */
function BrandRow({ corner }: { corner: ReactNode }) {
  const [row, setRow] = useState(0);
  const [brand, setBrand] = useState(0);
  const [side, setSide] = useState(0);
  const centred = !corner || row / 2 + brand / 2 + BRAND_GAP <= row - side;
  return (
    <View testID="missions-brand-row" className="min-h-11 justify-center" onLayout={(e) => setRow(e.nativeEvent.layout.width)}>
      <Text
        testID="missions-brand"
        onLayout={(e) => setBrand(e.nativeEvent.layout.width)}
        className={`${centred ? 'self-center' : 'self-start'} font-mono-bold text-base tracking-[6px] text-text-muted`}
      >
        RTAP
      </Text>
      {corner ? (
        <View testID="missions-brand-corner" className="absolute right-0" onLayout={(e) => setSide(e.nativeEvent.layout.width)}>
          {corner}
        </View>
      ) : null}
    </View>
  );
}

function SignedIn({ user, landscape, onOpen }: { user: User; landscape: boolean; onOpen: () => void }) {
  const callsign = (user.preferred_callsign ?? '').trim();
  const name = callsign || user.email;
  return (
    <View className={landscape ? 'gap-4' : 'flex-row items-center gap-4'}>
      <Pressable accessibilityRole="button" accessibilityLabel={`Account, ${name}`} onPress={onOpen} className="active:opacity-60 self-start">
        <Avatar text={initials(callsign)} confirmed={user.email_confirmed} landscape={landscape} />
      </Pressable>
      <View className={landscape ? 'gap-1' : 'flex-1 gap-1'}>
        <Pressable accessibilityRole="button" accessibilityLabel={`Account, ${name}`} onPress={onOpen} className="active:opacity-60 gap-1">
          <Text numberOfLines={callsign ? 2 : 1} className={callsign ? `font-mono-bold uppercase text-text ${landscape ? CALLSIGN_LANDSCAPE : CALLSIGN_PORTRAIT}` : 'text-lg font-bold text-text'}>
            {name}
          </Text>
          {callsign ? (
            <Text numberOfLines={1} className="text-base text-text-body">
              {user.email}
            </Text>
          ) : null}
        </Pressable>
        <IdChip publicId={user.public_id} />
      </View>
    </View>
  );
}

function Avatar({ text, confirmed, landscape }: { text: string; confirmed: boolean; landscape: boolean }) {
  const { colors } = useTheme();
  return (
    <View
      accessible
      accessibilityLabel={confirmed ? 'Email confirmed' : 'Email not confirmed'}
      className={`${landscape ? AVATAR_LANDSCAPE : AVATAR_PORTRAIT} items-center justify-center rounded-2xl bg-surface-raised`}>
      {text ? (
        <Text className={`font-mono-bold text-text ${landscape ? 'text-[20px]' : 'text-[24px]'}`}>{text}</Text>
      ) : (
        <View testID="account-avatar-icon">
          <Icon name="account-outline" size={landscape ? 24 : 28} color={colors.text} />
        </View>
      )}
      {/* The surface ring cuts the dot out of the avatar's corner. */}
      <View
        testID="account-status-dot"
        className={`absolute -bottom-1 -right-1 h-[18px] w-[18px] rounded-full border-[3px] border-surface-sunken ${confirmed ? 'bg-success' : 'bg-accent'}`}
      />
    </View>
  );
}

function IdChip({ publicId }: { publicId: string }) {
  const { colors } = useTheme();
  const [copied, setCopied] = useState(false);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  useEffect(
    () => () => {
      if (timer.current) clearTimeout(timer.current);
    },
    [],
  );
  const copy = async () => {
    await Clipboard.setStringAsync(publicId).catch(() => false);
    setCopied(true);
    if (timer.current) clearTimeout(timer.current);
    timer.current = setTimeout(() => setCopied(false), COPIED_MS);
  };
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={copied ? 'Copied' : 'Copy public ID'}
      onPress={() => void copy()}
      hitSlop={8}
      className="active:opacity-60 mt-1 flex-row items-center gap-1.5 self-start rounded-md border border-border-subtle bg-surface px-2.5 py-[3px]">
      <Text className="font-mono text-[13px] tracking-[2px] text-text-muted">ID</Text>
      <Text className="font-mono-bold text-[13px] text-text">{publicId}</Text>
      <Icon name={copied ? 'check' : 'content-copy'} size={14} color={colors.accent} />
    </Pressable>
  );
}

/** Signed out: an outlined pill with a hollow dot. It opens Sign in, so it still leads there when the prompt is folded away. */
function NotSignedInPill({ onPress }: { onPress: () => void }) {
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel="Not signed in. Sign in"
      onPress={onPress}
      hitSlop={8}
      className="active:opacity-60 flex-row items-center gap-2 rounded-full border border-border px-3 py-1.5">
      <View className="h-2 w-2 rounded-full border-[1.5px] border-text-muted" />
      <Text className="font-mono-bold text-[11px] tracking-[2px] text-text">NOT SIGNED IN</Text>
    </Pressable>
  );
}

function SignInPrompt({ landscape }: { landscape: boolean }) {
  return (
    <View className="gap-1.5">
      <Text accessibilityRole="header" className={`font-bold text-text ${landscape ? 'text-[22px] leading-[28px]' : 'text-[20px] leading-[26px]'}`}>
        {PROMPT_TITLE}
      </Text>
      <Text className={`text-text-muted ${landscape ? 'text-[15px] leading-[22px]' : 'text-[14px] leading-[20px]'}`}>
        {landscape ? PROMPT_LANDSCAPE : PROMPT_PORTRAIT}
      </Text>
    </View>
  );
}

/** Sign in (filled) and Create account (outlined): side by side in portrait, stacked at the bottom of the landscape column. */
function SignInButtons({ landscape, onSignIn, onRegister }: { landscape: boolean; onSignIn: () => void; onRegister: () => void }) {
  const { colors } = useTheme();
  const size = landscape ? 'h-[44px]' : 'h-[42px] flex-1';
  return (
    <View className={landscape ? 'gap-2.5' : 'flex-row gap-2.5'}>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel="Sign in"
        onPress={onSignIn}
        className={`active:opacity-60 ${size} flex-row items-center justify-center gap-2 rounded-xl bg-accent px-3`}>
        <Icon name="login" size={20} color={colors['on-accent']} />
        <Text numberOfLines={1} className="text-base font-bold text-on-accent">
          Sign in
        </Text>
      </Pressable>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel="Create account"
        onPress={onRegister}
        className={`active:opacity-60 ${size} items-center justify-center rounded-xl border border-border px-3`}>
        <Text numberOfLines={1} className="text-base font-bold text-text">
          Create account
        </Text>
      </Pressable>
    </View>
  );
}

/**
 * Folds its children away (height to 0, fading) when `collapsed`, and opens them again: a timed animation, not tied to
 * the finger, so the list under it doesn't jump twice as fast. Instant with Reduce Motion. Folded, it is out of reach of
 * touch and screen readers.
 */
function Collapsible({ collapsed, children }: { collapsed: boolean; children: ReactNode }) {
  const [height, setHeight] = useState<number | null>(null);
  const progress = useSharedValue(collapsed ? 1 : 0);
  useEffect(() => {
    progress.value = withTiming(collapsed ? 1 : 0, { duration: COLLAPSE_MS, easing: Easing.out(Easing.cubic), reduceMotion: ReduceMotion.System });
  }, [collapsed, progress]);
  const style = useAnimatedStyle(() => (height === null ? {} : { height: height * (1 - progress.value), opacity: 1 - progress.value }), [height]);
  return (
    <Animated.View
      testID="sign-in-prompt"
      style={[{ overflow: 'hidden' }, style]}
      pointerEvents={collapsed ? 'none' : 'auto'}
      accessibilityElementsHidden={collapsed}
      importantForAccessibility={collapsed ? 'no-hide-descendants' : 'auto'}>
      {/* Measured at its own height (the box above it is what shrinks). */}
      <View onLayout={(e) => setHeight(e.nativeEvent.layout.height)}>{children}</View>
    </Animated.View>
  );
}

function AccountButton({ compact = false, onPress }: { compact?: boolean; onPress: () => void }) {
  const { colors } = useTheme();
  if (compact) {
    return (
      <Pressable accessibilityRole="button" accessibilityLabel="Account" onPress={onPress} hitSlop={8} className="active:opacity-60 min-h-11 flex-row items-center gap-0.5">
        <Text className="text-base font-bold text-text">Account</Text>
        <Icon name="chevron-right" size={20} color={colors['text-muted']} />
      </Pressable>
    );
  }
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel="Account"
      onPress={onPress}
      className="active:opacity-60 min-h-11 flex-row items-center gap-3 rounded-xl border border-border px-4 py-2">
      <Icon name="account-outline" size={22} color={colors.text} />
      <Text className="flex-1 text-base font-bold text-text">Account</Text>
      <Icon name="chevron-right" size={20} color={colors['text-muted']} />
    </Pressable>
  );
}
