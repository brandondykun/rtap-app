import * as Clipboard from 'expo-clipboard';
import { useRouter } from 'expo-router';
import { Fragment, useEffect, useRef, useState, type ReactNode } from 'react';
import { Pressable, Text, View } from 'react-native';

import { Icon } from '@/components/ui/Icon';
import { useCallsignDraft } from '@/features/profile/use-callsign-draft';
import { api } from '@/lib/api/client';
import { failureMessage } from '@/lib/api/errors';
import { CALLSIGN_MAX, CALLSIGN_RULE } from '@/lib/identity/callsign';
import { useAccount } from '@/stores/account';
import { useMenu } from '@/stores/menu';
import { useTheme } from '@/theme/ThemeProvider';

import { callsignFlushCount, reconcileCallsign, saveCallsign } from './callsign-sync';
import { request } from './request';
import { AuthButton } from './ui/AuthButton';
import { AuthField } from './ui/AuthField';
import { AuthScreen } from './ui/AuthScreen';
import { FormError } from './ui/FormError';

/** How long Copy shows Copied. */
const COPIED_MS = 2000;

/**
 * Account: the email and whether it is confirmed (an unconfirmed one is prompted to finish), the public ID with Copy,
 * the callsign (edited by the same rules as in Settings), the subscription (none yet), Change password, Sign out and
 * Delete account. Opening it refreshes the user from the server; offline it shows the one stored on the phone. Nothing
 * here touches the maps on this phone.
 */
export function AccountScreen() {
  const router = useRouter();
  const user = useAccount((s) => s.user);

  // Opening Account answers the one-time accounts note.
  useEffect(() => {
    useAccount.getState().answerAccountsNote();
  }, []);

  // The stored user is shown at once; the server's, when it answers, replaces it (unless someone else signed in since,
  // or a callsign edit reached the account after it was asked for: then it is older than the user already stored).
  useEffect(() => {
    const flushesBefore = callsignFlushCount();
    void request(() => api.GET('/api/v1/me/')).then((result) => {
      const current = useAccount.getState().user;
      if (callsignFlushCount() !== flushesBefore) return;
      if ('data' in result && current && current.id === result.data.id) {
        useAccount.getState().setUser(result.data);
        void reconcileCallsign(result.data);
      }
    });
  }, []);

  if (!user) {
    // Signed out while open (the session ended elsewhere): say so; the map tells why once it is back in view.
    const signIn = () => router.replace('/account/sign-in?from=menu');
    return (
      <AuthScreen eyebrow="Account" title="Account" subtitle="You're signed out." onBack={() => router.back()}>
        <AuthButton title="Sign in" variant="primary" onPress={signIn} />
      </AuthScreen>
    );
  }
  return <SignedIn user={user} />;
}

type User = NonNullable<ReturnType<typeof useAccount.getState>['user']>;

function SignedIn({ user }: { user: User }) {
  const router = useRouter();
  const { colors } = useTheme();
  const callsign = useCallsignDraft(saveCallsign);
  const [confirming, setConfirming] = useState(false);
  const [confirmError, setConfirmError] = useState<string | null>(null);
  const [signingOut, setSigningOut] = useState(false);
  const [copied, setCopied] = useState(false);
  const copiedTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  useEffect(
    () => () => {
      if (copiedTimer.current) clearTimeout(copiedTimer.current);
    },
    [],
  );

  const copy = async () => {
    await Clipboard.setStringAsync(user.public_id).catch(() => false);
    setCopied(true);
    if (copiedTimer.current) clearTimeout(copiedTimer.current);
    copiedTimer.current = setTimeout(() => setCopied(false), COPIED_MS);
  };

  /** Sends a fresh code, then opens Confirm email over Account (back returns here). A code sent moments ago still counts. */
  const confirm = async () => {
    if (confirming) return;
    setConfirmError(null);
    setConfirming(true);
    const result = await request(() => api.POST('/api/v1/auth/confirm-email/resend/'));
    setConfirming(false);
    if ('data' in result || result.failure.kind === 'rate_limited') {
      router.push({ pathname: '/account/confirm', params: { from: 'menu', screens: '1' } });
    } else {
      setConfirmError(failureMessage(result.failure));
    }
  };

  /** Signed out on this phone at once (the server is told best-effort), and back to the map. Maps and callsign stay. */
  const signOut = async () => {
    if (signingOut) return;
    setSigningOut(true);
    await useAccount.getState().signOut();
    useMenu.getState().closeMenu();
    router.back();
  };

  const status = user.email_confirmed ? (
    <View className="flex-row items-center gap-1.5">
      <Icon name="check-circle-outline" size={16} color={colors.success} />
      <Text className="font-mono-bold text-xs tracking-[2px] text-success">CONFIRMED</Text>
    </View>
  ) : (
    <Text className="font-mono-bold text-xs tracking-[2px] text-accent">NOT CONFIRMED</Text>
  );

  const copyLabel = copied ? 'Copied' : 'Copy public ID';
  const copyButton = (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={copyLabel}
      onPress={() => void copy()}
      hitSlop={8}
      className="active:opacity-60 min-h-11 flex-row items-center gap-1.5 rounded-xl border border-border px-3">
      <Icon name={copied ? 'check' : 'content-copy'} size={18} color={colors.accent} />
      <Text className="font-mono-bold text-sm text-text">{copied ? 'Copied' : 'Copy'}</Text>
    </Pressable>
  );

  return (
    <AuthScreen eyebrow="Signed in" title="Account" subtitle="Your maps stay on this phone, signed in or not." onBack={() => router.back()}>
      {user.email_confirmed ? null : (
        <View testID="confirm-prompt" className="gap-3 rounded-2xl border border-accent bg-surface-sunken p-4">
          <Text className="font-mono text-base leading-6 text-text">{"Your email isn't confirmed yet. Team sharing unlocks once it is."}</Text>
          <AuthButton title="Confirm your email" variant="primary" onPress={() => void confirm()} busy={confirming} />
          <FormError message={confirmError} />
        </View>
      )}
      <View testID="account-details" className="overflow-hidden rounded-2xl border border-border bg-surface-sunken">
        {[
          <Detail key="email" label="Email" action={status}>
            {user.email}
          </Detail>,
          <Detail key="id" label="Public ID" action={copyButton} hint="Teammates use it to find you.">
            {user.public_id}
          </Detail>,
          <Detail key="sub" label="Subscription">
            No subscription
          </Detail>,
        ].map((row, i) => (
          <Fragment key={row.key}>
            {i > 0 ? <View className="h-px bg-border" /> : null}
            {row}
          </Fragment>
        ))}
      </View>
      <View className="gap-2">
        <AuthField
          label="Callsign"
          placeholder="e.g. VIPER 6"
          value={callsign.text}
          onChangeText={callsign.change}
          onSubmitEditing={callsign.commit}
          onBlur={callsign.commit}
          error={callsign.invalid ? CALLSIGN_RULE : null}
          autoCapitalize="characters"
          autoCorrect={false}
          maxLength={CALLSIGN_MAX + 4}
          returnKeyType="done"
        />
        {callsign.invalid ? null : <Text className="font-mono text-sm text-text-muted">How your team will see you once missions are shared.</Text>}
      </View>
      <View className="gap-3">
        <AuthButton title="Change password" variant="secondary" icon="lock-reset" onPress={() => router.push('/account/change-password')} />
        <AuthButton title="Sign out" variant="secondary" icon="logout" onPress={() => void signOut()} busy={signingOut} />
      </View>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel="Delete account"
        onPress={() => router.push('/account/delete')}
        hitSlop={8}
        className="active:opacity-60 min-h-12 flex-row items-center justify-center gap-2 self-center px-4">
        <Icon name="trash-can-outline" size={20} color={colors.danger} />
        <Text className="font-mono-bold text-sm tracking-[2px] text-danger">DELETE ACCOUNT</Text>
      </Pressable>
    </AuthScreen>
  );
}

/** One line of the details card: a tracked label, its value (wrapping at large text), and an action or badge at the right. */
function Detail({ label, children, action, hint }: { label: string; children: ReactNode; action?: ReactNode; hint?: string }) {
  return (
    <View className="flex-row flex-wrap items-center justify-between gap-x-3 gap-y-2 p-4">
      <View className="min-w-32 shrink grow gap-1">
        <Text className="font-mono-bold text-xs tracking-[2px] text-text-muted">{label.toUpperCase()}</Text>
        <Text className="font-mono text-base text-text">{children}</Text>
        {hint ? <Text className="font-mono text-sm text-text-muted">{hint}</Text> : null}
      </View>
      {action}
    </View>
  );
}
