import * as Clipboard from 'expo-clipboard';
import { useRouter } from 'expo-router';
import { useEffect, useRef, useState } from 'react';
import { Pressable, Text, View } from 'react-native';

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
const GUEST_COPY = 'Missions stay on this phone. Sign in to get a callsign your team can see.';
// Opened from here, the account screens close back to the missions when done.
const SIGN_IN = { pathname: '/account/sign-in', params: { from: 'menu' } } as const;
const REGISTER = { pathname: '/account/register', params: { from: 'menu' } } as const;

/**
 * The top of the missions: RTAP, then who is signed in (initials, callsign, email, public ID, and Account) or, signed
 * out, GUEST with Sign in and Create account. Only RTAP when this build has no account server. Portrait lays the avatar
 * beside the text; landscape (the left column) stacks them, with the buttons at the bottom of the column.
 */
export function MissionsAccountPanel({ landscape }: { landscape: boolean }) {
  const router = useRouter();
  const user = useAccount((s) => s.user);
  const available = getApiUrl() !== null;
  const openAccount = () => router.push('/account');
  // Create account always sits over Sign in: its finish steps count the screens under it.
  const register = () => {
    router.push(SIGN_IN);
    router.push(REGISTER);
  };

  const accountCorner = available && user && !landscape ? <AccountButton compact onPress={openAccount} /> : null;
  const brand = (
    <View className="min-h-11 justify-center">
      <Text className="text-center font-mono-bold text-base tracking-[6px] text-text-muted">RTAP</Text>
      {accountCorner ? <View className="absolute right-0">{accountCorner}</View> : null}
    </View>
  );
  if (!available) return <View testID="missions-account">{brand}</View>;

  const profile = user ? <SignedIn user={user} landscape={landscape} onOpen={openAccount} /> : <Guest landscape={landscape} />;
  const actions = user ? (
    landscape ? <AccountButton onPress={openAccount} /> : null
  ) : (
    <GuestActions landscape={landscape} onSignIn={() => router.push(SIGN_IN)} onRegister={register} />
  );

  if (landscape) {
    return (
      <View testID="missions-account" className="flex-1 gap-6">
        {brand}
        {profile}
        <View className="min-h-6 flex-1" />
        {actions}
      </View>
    );
  }
  return (
    <View testID="missions-account" className="gap-6">
      {brand}
      <View className="gap-4">
        {profile}
        {actions ? <View className="pl-[74px]">{actions}</View> : null}
      </View>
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

function Guest({ landscape }: { landscape: boolean }) {
  const { colors } = useTheme();
  return (
    <View className={landscape ? 'gap-4' : 'flex-row items-center gap-4'}>
      <View className={`${landscape ? AVATAR_LANDSCAPE : AVATAR_PORTRAIT} items-center justify-center self-start rounded-2xl border-2 border-dashed border-border`}>
        <Icon name="account-outline" size={landscape ? 24 : 28} color={colors['text-muted']} />
      </View>
      <View className={landscape ? 'gap-2' : 'flex-1 gap-2'}>
        <Text className={`font-mono-bold text-text-muted ${landscape ? CALLSIGN_LANDSCAPE : CALLSIGN_PORTRAIT}`}>GUEST</Text>
        <Text className="text-base text-text-muted">{GUEST_COPY}</Text>
      </View>
    </View>
  );
}

function GuestActions({ landscape, onSignIn, onRegister }: { landscape: boolean; onSignIn: () => void; onRegister: () => void }) {
  const { colors } = useTheme();
  return (
    <View className={landscape ? 'gap-4' : 'flex-row flex-wrap items-center gap-x-6 gap-y-3'}>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel="Sign in"
        onPress={onSignIn}
        className={`active:opacity-60 min-h-11 flex-row items-center justify-center gap-1 rounded-xl border border-accent bg-accent-wash px-4 py-2 ${landscape ? '' : 'self-start'}`}>
        <Text className="text-lg font-bold text-accent">Sign in</Text>
        <Icon name="chevron-right" size={22} color={colors.accent} />
      </Pressable>
      <Pressable accessibilityRole="button" accessibilityLabel="Create account" onPress={onRegister} hitSlop={8} className="active:opacity-60 items-center py-2">
        <Text className="text-lg font-bold text-text">Create account</Text>
      </Pressable>
    </View>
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
