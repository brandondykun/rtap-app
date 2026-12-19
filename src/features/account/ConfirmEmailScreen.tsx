import { useFocusEffect, useRouter } from 'expo-router';
import { useCallback, useEffect, useRef, useState } from 'react';
import { BackHandler, Pressable, Text, View } from 'react-native';

import { api } from '@/lib/api/client';
import { failureMessage, type ApiFailure } from '@/lib/api/errors';
import { useAccount } from '@/stores/account';
import { useMenu } from '@/stores/menu';

import type { SignInFrom } from './after-sign-in';
import { reconcileCallsign } from './callsign-sync';
import { keepSignIn } from './phone-switch';
import { finish, request } from './request';
import { AuthButton } from './ui/AuthButton';
import { AuthField } from './ui/AuthField';
import { AuthScreen, useAuthLandscape } from './ui/AuthScreen';
import { CodeInput } from '@/components/ui/CodeInput';
import { FormError } from './ui/FormError';

const CODE_LENGTH = 6;
/** The server's wait between codes. */
const RESEND_SECONDS = 60;
const WRONG_CODE = "That code didn't work.";

type Props = {
  from: SignInFrom;
  /** How many account screens are open, this one included: 2 after Create account (Sign in under it), 1 from Account. */
  screens?: number;
  /** Create account opened this account's own missions file: the mission map that was under the menu is gone. */
  switched?: boolean;
  /** Seconds before Resend: a code was sent just before this opened (60 s), or the server named the wait left. */
  wait?: number;
};

/**
 * Confirm email: the six-digit code the server emailed, the address with Change (fixes a mistyped one and sends a new
 * code there), VERIFY, and RESEND CODE with its countdown. Success replaces the tokens (the new one carries the
 * confirmation). Leaving, by back or by success, keeps the person signed in: from the welcome on to the missions, from
 * the menu on to Account, which prompts an unconfirmed account to finish.
 */
export function ConfirmEmailScreen({ from, screens = 1, switched = false, wait: initialWait = RESEND_SECONDS }: Props) {
  const router = useRouter();
  const landscape = useAuthLandscape();
  const user = useAccount((s) => s.user);
  const address = user?.email ?? '';
  const [code, setCode] = useState('');
  const [codeError, setCodeError] = useState<string | null>(null);
  const [formError, setFormError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [wait, setWait] = useState(initialWait);
  const [resending, setResending] = useState(false);
  const [changing, setChanging] = useState(false);
  const [newEmail, setNewEmail] = useState('');
  const [emailError, setEmailError] = useState<string | null>(null);

  // One tick a second while a wait is running.
  const waiting = wait > 0;
  useEffect(() => {
    if (!waiting) return;
    const id = setInterval(() => setWait((w) => Math.max(0, w - 1)), 1000);
    return () => clearInterval(id);
  }, [waiting]);

  /**
   * Leaves the account screens, signed in. From the welcome: the missions. From the menu: closed, on to Account; after
   * a switch, Account opens over the missions list (the map that was under the menu belongs to the other account).
   */
  const leaveAfter = (afterSwitch: boolean) => {
    if (from === 'welcome') {
      if (screens > 1) router.dismiss(screens - 1);
      router.replace('/');
      return;
    }
    useMenu.getState().closeMenu();
    if (afterSwitch) router.dismissAll();
    else router.dismiss(screens);
    // Opened from Create account, Account is not under it yet.
    if (screens > 1) router.push('/account');
  };
  const leave = () => leaveAfter(switched);

  // Android's back button leaves the same way the arrow does (the edge swipe is off for this screen).
  const leaveRef = useRef(leave);
  useEffect(() => {
    leaveRef.current = leave;
  });
  // Only while this screen is focused: a screen opened above it keeps Android's back for itself.
  useFocusEffect(
    useCallback(() => {
      const sub = BackHandler.addEventListener('hardwareBackPress', () => {
        leaveRef.current();
        return true;
      });
      return () => sub.remove();
    }, []),
  );

  const clearErrors = () => {
    setCodeError(null);
    setFormError(null);
  };

  const verify = async () => {
    if (busy || code.length !== CODE_LENGTH) return;
    clearErrors();
    setBusy(true);
    const result = await request(() => api.POST('/api/v1/auth/confirm-email/', { body: { code } }));
    if ('data' in result) {
      await finish(async () => {
        // The new tokens carry the confirmation: they replace the old ones. Same account, so normally no switch.
        const kept = await keepSignIn(result.data);
        await reconcileCallsign(result.data.user, { quiet: switched || kept.switched });
        leaveAfter(switched || kept.switched);
      }, setFormError);
    } else if (result.failure.kind === 'api' && result.failure.code === 'invalid_code') {
      setCode('');
      setCodeError(WRONG_CODE);
    } else {
      setFormError(failureMessage(result.failure));
      if (result.failure.kind === 'rate_limited') setWait(result.failure.waitSeconds);
    }
    setBusy(false);
  };

  /** A new code was asked for (or sent with a new address): its wait starts, or the one the server named. */
  const startWait = (f?: ApiFailure) => setWait(f?.kind === 'rate_limited' ? f.waitSeconds : RESEND_SECONDS);

  const resend = async () => {
    if (resending || waiting) return;
    clearErrors();
    setResending(true);
    const result = await request(() => api.POST('/api/v1/auth/confirm-email/resend/'));
    if ('data' in result) startWait();
    else if (result.failure.kind === 'rate_limited') startWait(result.failure);
    else setFormError(failureMessage(result.failure));
    setResending(false);
  };

  const sendToNewEmail = async () => {
    if (busy) return;
    const next = newEmail.trim();
    setEmailError(null);
    if (!next) return setEmailError('Enter your email.');
    setBusy(true);
    const result = await request(() => api.POST('/api/v1/auth/change-email/', { body: { email: next } }));
    if ('data' in result) {
      useAccount.getState().setUser(result.data);
      setChanging(false);
      setNewEmail('');
      setCode('');
      clearErrors();
      startWait();
    } else {
      const f = result.failure;
      if (f.kind === 'rate_limited') startWait(f);
      if (f.kind === 'api' && f.fields.email) setEmailError(f.fields.email[0]);
      else setEmailError(failureMessage(f));
    }
    setBusy(false);
  };

  const subtitle = (
    <View className="gap-1">
      <Text className="font-mono text-base leading-6 text-text-muted">Enter the 6-digit code we sent to</Text>
      <View className="flex-row flex-wrap items-center gap-x-2">
        <Text className="shrink font-mono-bold text-base leading-6 text-text">{address}</Text>
        <Text className="font-mono text-base text-text-muted">·</Text>
        {changing ? null : (
          <Pressable accessibilityRole="button" accessibilityLabel="Change" onPress={() => setChanging(true)} hitSlop={8} className="active:opacity-60">
            <Text className="font-mono-bold text-base text-accent">Change</Text>
          </Pressable>
        )}
      </View>
    </View>
  );

  const resendTitle = waiting ? `Resend in ${wait} s` : 'Resend code';

  return (
    <AuthScreen eyebrow="Verify email" title="Confirm email" subtitle={subtitle} onBack={leave}>
      {changing ? (
        <>
          <AuthField
            label="New email"
            value={newEmail}
            onChangeText={(text) => {
              setNewEmail(text);
              setEmailError(null);
            }}
            error={emailError}
            textContentType="emailAddress"
            autoComplete="email"
            keyboardType="email-address"
            autoCapitalize="none"
            autoCorrect={false}
            autoFocus
            returnKeyType="send"
            onSubmitEditing={() => void sendToNewEmail()}
          />
          <AuthButton title="Send code" variant="primary" onPress={() => void sendToNewEmail()} busy={busy} />
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Cancel"
            onPress={() => {
              setChanging(false);
              setEmailError(null);
            }}
            hitSlop={8}
            className="active:opacity-60 self-start">
            <Text className="font-mono-bold text-base text-accent">Cancel</Text>
          </Pressable>
        </>
      ) : (
        <>
          <View className="gap-2">
            <Text className="font-mono-bold text-xs tracking-[2px] text-text-muted">CODE</Text>
            <CodeInput
              value={code}
              onChange={(text) => {
                setCode(text);
                setCodeError(null);
              }}
              length={CODE_LENGTH}
              error={codeError}
            />
          </View>
          <View className="gap-3">
            <AuthButton title="Verify" variant="primary" onPress={() => void verify()} disabled={code.length !== CODE_LENGTH} busy={busy} />
            <FormError message={formError} />
          </View>
          <View className="h-px bg-border" />
          <View className="flex-row items-center justify-between gap-4">
            <Text className="shrink font-mono text-sm leading-6 text-text-muted">
              {"Didn't get it?"}
              {landscape ? ' ' : '\n'}
              {landscape ? 'Check spam.' : 'Check your spam folder.'}
            </Text>
            <AuthButton title={resendTitle} variant="secondary" icon="refresh" onPress={() => void resend()} disabled={waiting} busy={resending} />
          </View>
        </>
      )}
    </AuthScreen>
  );
}
