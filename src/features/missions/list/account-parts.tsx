import * as Clipboard from 'expo-clipboard';
import { useRouter } from 'expo-router';
import { useEffect, useRef, useState, type ReactNode } from 'react';
import { Pressable, Text, View } from 'react-native';
import Animated, { useAnimatedStyle, type SharedValue } from 'react-native-reanimated';

import { Icon } from '@/components/ui/Icon';
import { activeSubscription, PLAN_NAMES } from '@/features/account/subscription';
import { useAgeNow } from '@/features/live/age';
import type { components } from '@/lib/api/schema';
import { useTheme } from '@/theme/ThemeProvider';

import { initials } from '../format';
import { fadeFolded } from './account-collapse';

export type User = components['schemas']['User'];

const COPIED_MS = 2000;
export const PROMPT_TITLE = 'Sign in to join your team';
// Opened from here, the account screens close back to the missions when done.
const SIGN_IN = { pathname: '/account/sign-in', params: { from: 'menu' } } as const;
const REGISTER = { pathname: '/account/register', params: { from: 'menu' } } as const;

export function useAccountRoutes() {
  const router = useRouter();
  return {
    openAccount: () => router.push('/account'),
    signIn: () => router.push(SIGN_IN),
    // Create account always sits over Sign in: its finish steps count the screens under it.
    register: () => {
      router.push(SIGN_IN);
      router.push(REGISTER);
    },
  };
}

/** The callsign, or the email when there is none. */
export function displayName(user: User): { callsign: string; name: string } {
  const callsign = (user.preferred_callsign ?? '').trim();
  return { callsign, name: callsign || user.email };
}

export function Brand() {
  return <Text className="font-mono-bold text-base tracking-[6px] text-text-muted">RTAP</Text>;
}

// Avatar sizes from the designs (points): the portrait header, the landscape column, the landscape rail, the folded chip.
// `glyph` is the badge's icon size; the chip's badge is too small for one, so it is a plain dot.
const AVATAR = {
  portrait: { box: 'h-[60px] w-[60px] rounded-2xl', text: 'text-[24px]', icon: 28, badge: 'h-[22px] w-[22px] border-[3px] -bottom-1.5 -right-1.5', glyph: 12 },
  landscape: { box: 'h-[52px] w-[52px] rounded-2xl', text: 'text-[20px]', icon: 24, badge: 'h-[22px] w-[22px] border-[3px] -bottom-1.5 -right-1.5', glyph: 12 },
  rail: { box: 'h-[44px] w-[44px] rounded-xl', text: 'text-[16px]', icon: 20, badge: 'h-[18px] w-[18px] border-[3px] -bottom-1 -right-1', glyph: 10 },
  chip: { box: 'h-[26px] w-[26px] rounded-full', text: 'text-[10px]', icon: 14, badge: 'h-[10px] w-[10px] border-2 -bottom-0.5 -right-0.5', glyph: 0 },
} as const;

export type AvatarBadge = 'unconfirmed' | 'subscription' | 'op_pass' | null;

/**
 * What the avatar's corner badge shows, most pressing first: an email not confirmed yet (nothing can be shared until it
 * is), then a running subscription, then an Op Pass not used yet or still running; none of these, no badge.
 */
export function avatarBadge(user: User, now: number): AvatarBadge {
  if (!user.email_confirmed) return 'unconfirmed';
  if (activeSubscription(user, now)) return 'subscription';
  const pass = (user.op_passes ?? []).some((p) => p.expires_at === null || Date.parse(p.expires_at) > now);
  return pass ? 'op_pass' : null;
}

const BADGE = {
  unconfirmed: { icon: 'exclamation-thick', fill: 'bg-danger', glyph: 'on-danger-subtle' },
  subscription: { icon: 'star', fill: 'bg-accent', glyph: 'on-accent' },
  op_pass: { icon: 'ticket', fill: 'bg-accent', glyph: 'on-accent' },
} as const;

function badgeLabel(badge: AvatarBadge, user: User, now: number): string {
  switch (badge) {
    case 'unconfirmed':
      return 'Email not confirmed';
    case 'subscription': {
      const sub = activeSubscription(user, now);
      return sub ? `${PLAN_NAMES[sub.plan]} subscription` : 'Subscription';
    }
    case 'op_pass':
      return 'Op Pass';
    default:
      return 'No plan';
  }
}

/**
 * Initials (or a person icon) with a badge in the corner: a red ! while the email is not confirmed, else an amber star for
 * a subscription or an amber ticket for an Op Pass; no badge without either. Read against the time it was drawn.
 */
export function Avatar({
  text,
  user,
  size,
  ring = 'border-surface-sunken',
}: {
  text: string;
  user: User;
  size: keyof typeof AVATAR;
  /** The badge's ring: the colour behind the avatar, so the badge looks cut out of its corner (Account's card: surface). */
  ring?: string;
}) {
  const { colors } = useTheme();
  // The shared ticking clock: a plan or pass that ends drops off by itself, not only when this is drawn again.
  const now = useAgeNow();
  const s = AVATAR[size];
  const badge = avatarBadge(user, now);
  const b = badge ? BADGE[badge] : null;
  return (
    <View accessible accessibilityLabel={badgeLabel(badge, user, now)} className={`${s.box} items-center justify-center bg-surface-raised`}>
      {text ? (
        <Text className={`font-mono-bold text-text ${s.text}`}>{text}</Text>
      ) : (
        <View testID="account-avatar-icon">
          <Icon name="account-outline" size={s.icon} color={colors.text} />
        </View>
      )}
      {/* The surface ring cuts the badge out of the avatar's corner. */}
      {b ? (
        <View
          testID={`account-badge-${badge}`}
          className={`absolute ${s.badge} items-center justify-center rounded-full ${ring} ${b.fill}`}>
          {s.glyph > 0 ? <Icon name={b.icon} size={s.glyph} color={colors[b.glyph]} /> : null}
        </View>
      ) : null}
    </View>
  );
}

export function IdChip({ publicId }: { publicId: string }) {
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

/**
 * The account's plan beside its ID: FREE, or the tier and its players (SQUAD · 9), and any Op Passes not used yet.
 * Tapping it opens Plans, to see the plan or get one. Read against the time the panel was drawn, as Account does.
 */
export function PlanChip({ user }: { user: User }) {
  const router = useRouter();
  const { colors } = useTheme();
  // The shared ticking clock: a plan or pass that ends drops off by itself, not only when this is drawn again.
  const now = useAgeNow();
  const sub = activeSubscription(user, now);
  const passes = (user.op_passes ?? []).filter((p) => p.mission === null && p.expires_at === null).length;
  const plan = sub ? `${PLAN_NAMES[sub.plan]} · ${sub.seats}` : 'Free';
  const passText = passes > 0 ? `${passes} ${passes === 1 ? 'pass' : 'passes'}` : null;
  const label = `Plan: ${sub ? `${PLAN_NAMES[sub.plan]}, ${sub.seats} members` : 'free'}${passText ? `, ${passText} not used yet` : ''}. Opens Plans`;
  return (
    <Pressable
      testID="plan-chip"
      accessibilityRole="button"
      accessibilityLabel={label}
      onPress={() => router.push('/plans')}
      hitSlop={8}
      className="active:opacity-60 mt-1 flex-row items-center gap-1.5 self-start rounded-md border border-border-subtle bg-surface px-2.5 py-[3px]">
      <Icon name={sub ? 'star' : 'star-outline'} size={14} color={sub ? colors.accent : colors['text-muted']} />
      <Text className={`font-mono-bold text-[13px] uppercase tracking-[1px] ${sub ? 'text-text' : 'text-text-muted'}`}>{plan}</Text>
      {passText ? (
        <>
          <View className="h-3 w-px bg-border" />
          <Icon name="ticket-outline" size={14} color={colors.accent} />
          <Text className="font-mono-bold text-[13px] uppercase tracking-[1px] text-text">{passText}</Text>
        </>
      ) : null}
    </Pressable>
  );
}

/** The hollow dot and NOT SIGNED IN, the inside of the signed-out pill. */
export function NotSignedInLabel() {
  return (
    <View className="flex-row items-center gap-2">
      <View className="h-2 w-2 rounded-full border-[1.5px] border-text-muted" />
      <Text numberOfLines={1} className="font-mono-bold text-[11px] tracking-[2px] text-text">
        NOT SIGNED IN
      </Text>
    </View>
  );
}

const NUDGE = 'absolute -right-1 -top-1 h-3 w-3 rounded-full border-2 border-surface-sunken bg-accent';

/**
 * Signed out and folded: an amber dot on the control that opens the prompt again, so signing in isn't forgotten. It is
 * always there and fades with the fold (`progress`, 0 open to 1 folded); mounting and unmounting it with Reanimated's
 * entering/exiting animations held up the fold opening again.
 */
export function SignInNudge({ progress }: { progress: SharedValue<number> }) {
  const style = useAnimatedStyle(() => {
    const o = fadeFolded(progress.get());
    return { opacity: o, transform: [{ scale: 0.6 + 0.4 * o }] };
  });
  return <Animated.View testID="sign-in-nudge" style={style} pointerEvents="none" className={NUDGE} />;
}

/** The same dot, still: on the landscape rail, which only shows folded. */
export function StaticNudge() {
  return <View testID="sign-in-nudge" pointerEvents="none" className={NUDGE} />;
}

export function SignInPrompt({ body, large }: { body: string; large: boolean }) {
  return (
    <View className="gap-1.5">
      <Text accessibilityRole="header" className={`font-bold text-text ${large ? 'text-[22px] leading-[28px]' : 'text-[20px] leading-[26px]'}`}>
        {PROMPT_TITLE}
      </Text>
      <Text className={`text-text-muted ${large ? 'text-[15px] leading-[22px]' : 'text-[14px] leading-[20px]'}`}>{body}</Text>
    </View>
  );
}

/** Sign in (filled) and Create account (outlined): side by side in portrait, stacked at the bottom of the landscape column. */
export function SignInButtons({ stacked, onSignIn, onRegister }: { stacked: boolean; onSignIn: () => void; onRegister: () => void }) {
  const { colors } = useTheme();
  const size = stacked ? 'h-[44px]' : 'h-[42px] flex-1';
  return (
    <View className={stacked ? 'gap-2.5' : 'flex-row gap-2.5'}>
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

export function AccountButton({ onPress }: { onPress: () => void }) {
  const { colors } = useTheme();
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

// Sizes from the design (points, not the rem scale): the callsign, a step smaller in the narrow landscape column.
const CALLSIGN_ROW = 'text-[24px] leading-[30px] tracking-[1.5px]';
const CALLSIGN_STACKED = 'text-[20px] leading-[26px] tracking-[1px]';

/**
 * Who is signed in: avatar, callsign, email and the public ID. Portrait lays the avatar beside the text (with `aside` at
 * the end of the row); the landscape column stacks them. The avatar and name open the account screen.
 */
export function Profile({ user, stacked, onOpen, aside }: { user: User; stacked: boolean; onOpen: () => void; aside?: ReactNode }) {
  const { callsign, name } = displayName(user);
  return (
    <View className={stacked ? 'gap-4' : 'flex-row items-start gap-4'}>
      <Pressable accessibilityRole="button" accessibilityLabel={`Account, ${name}`} onPress={onOpen} className="active:opacity-60 self-start">
        <Avatar text={initials(callsign)} user={user} size={stacked ? 'landscape' : 'portrait'} />
      </Pressable>
      <View className={stacked ? 'gap-1' : 'flex-1 gap-1'}>
        <Pressable accessibilityRole="button" accessibilityLabel={`Account, ${name}`} onPress={onOpen} className="active:opacity-60 gap-1">
          <Text numberOfLines={callsign ? 2 : 1} className={callsign ? `font-mono-bold uppercase text-text ${stacked ? CALLSIGN_STACKED : CALLSIGN_ROW}` : 'text-lg font-bold text-text'}>
            {name}
          </Text>
          {callsign ? (
            <Text numberOfLines={1} className="text-base text-text-body">
              {user.email}
            </Text>
          ) : null}
        </Pressable>
        <View className="flex-row flex-wrap items-center gap-2">
          <IdChip publicId={user.public_id} />
          <PlanChip user={user} />
        </View>
      </View>
      {aside}
    </View>
  );
}
