import { useRouter } from 'expo-router';
import { useEffect, useState } from 'react';
import { Text, View } from 'react-native';

import { api } from '@/lib/api/client';
import { failureMessage, type ApiFailure } from '@/lib/api/errors';

import { afterSignIn, type SignInFrom } from './after-sign-in';
import { deviceLabel } from './device-label';
import { clearRestorePassword, restorePassword } from './restore-handoff';
import { finish, request, WRONG_CREDENTIALS } from './request';
import { useCombineConfirm } from './use-combine-confirm';
import { AuthButton } from './ui/AuthButton';
import { AuthField } from './ui/AuthField';
import { AuthScreen, useAuthLandscape } from './ui/AuthScreen';
import { FormError } from './ui/FormError';

const DAY_MS = 24 * 3600_000;
/** The server's grace period: the account is deleted this many days after it was asked for. */
const WINDOW_DAYS = 30;
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

const dayMonth = (d: Date) => `${MONTHS[d.getMonth()]} ${d.getDate()}`;

type Props = {
  email: string;
  from: SignInFrom;
  /** When the account is deleted (ISO), from the server's refusal. Without it the countdown is left out. */
  due?: string;
  /** Sign in handed the password over (`restore-handoff`): no field for it. Without one, it is asked for. */
  withPassword?: boolean;
  /** How many account screens are open, this one included: Sign in under it is 2 (the default), Create account between is 3. */
  screens?: number;
};

/**
 * Restore account: shown when signing in hits an account scheduled for deletion. The address, a countdown to the
 * deletion over the 30-day window, RESTORE ACCOUNT (restores and signs in) and SIGN OUT (leaves; the deletion stays
 * scheduled). From Sign in the password is already known; otherwise (from Create account) it is asked for, with Forgot?.
 */
export function RestoreScreen({ email, from, due, withPassword = false, screens = 2 }: Props) {
  const router = useRouter();
  const landscape = useAuthLandscape();
  // Read once: it stays in this screen's state, and leaves memory when the screen goes.
  const [handed] = useState(() => (withPassword ? restorePassword() : null));
  const [password, setPassword] = useState('');
  const [fieldError, setFieldError] = useState<string | null>(null);
  const [formError, setFormError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const { confirm, dialog } = useCombineConfirm();
  useEffect(() => () => clearRestorePassword(), []);

  const showFailure = (f: ApiFailure) => {
    if (f.kind === 'api' && f.code === 'invalid_credentials') return setFormError(WRONG_CREDENTIALS);
    if (f.kind === 'api' && f.fields.password && !handed) return setFieldError(f.fields.password[0]);
    setFormError(failureMessage(f));
  };

  const submit = async () => {
    if (busy) return;
    const secret = handed ?? password;
    setFormError(null);
    setFieldError(secret ? null : 'Enter your password.');
    if (!secret) return;

    setBusy(true);
    const result = await request(() => api.POST('/api/v1/auth/restore/', { body: { email, password: secret, device_label: deviceLabel() } }));
    if ('data' in result) {
      clearRestorePassword();
      // The screens it was reached through are still open under it.
      await finish(() => afterSignIn(result.data, from, screens, confirm), setFormError);
    } else {
      showFailure(result.failure);
    }
    setBusy(false);
  };

  const signOut = () => {
    clearRestorePassword();
    router.back();
  };

  const signOutButton = <AuthButton title="Sign out" variant="secondary" onPress={signOut} />;

  return (
    <AuthScreen
      eyebrow="Pending deletion"
      title="Restore account?"
      tone="warning"
      subtitle={
        <Text className="font-mono text-base leading-7 text-text-muted">
          <Text className="font-mono-bold text-text">{email}</Text>
          {' is scheduled for deletion. Restore it to keep your missions, units and points.'}
        </Text>
      }
      footer={
        landscape ? undefined : (
          <View className="w-full gap-3">
            <AuthButton title="Restore account" variant="primary" icon="refresh" onPress={() => void submit()} busy={busy} />
            <FormError message={formError} />
            {signOutButton}
            <Text className="mt-2 text-center font-mono text-sm text-text-muted">Signing out keeps the deletion scheduled.</Text>
          </View>
        )
      }>
      {due ? <Countdown due={due} /> : null}
      {handed ? null : (
        <AuthField
          label="Password"
          value={password}
          onChangeText={(text) => {
            setPassword(text);
            setFieldError(null);
          }}
          error={fieldError}
          secure
          textContentType="password"
          autoComplete="current-password"
          autoCapitalize="none"
          autoCorrect={false}
          returnKeyType="go"
          onSubmitEditing={() => void submit()}
          labelAction={{ title: 'Forgot?', onPress: () => router.push({ pathname: '/account/forgot', params: { email, from, screens: String(screens + 1) } }) }}
        />
      )}
      {landscape ? (
        <>
          <View className="gap-3">
            <AuthButton title="Restore account" variant="primary" icon="refresh" onPress={() => void submit()} busy={busy} />
            <FormError message={formError} />
          </View>
          <View className="flex-row items-center gap-6">
            {signOutButton}
            <Text className="shrink font-mono text-sm text-text-muted">Keeps the deletion scheduled.</Text>
          </View>
        </>
      ) : null}
      {dialog}
    </AuthScreen>
  );
}

/** DELETES IN: the days left (amber), the date, and a bar of the 30 days, those gone grey and those left amber. */
function Countdown({ due }: { due: string }) {
  // Counted from when the screen opened: it is open for minutes, not days.
  const [now] = useState(() => Date.now());
  const dueAt = new Date(due);
  const left = Math.min(WINDOW_DAYS, Math.max(0, Math.ceil((dueAt.getTime() - now) / DAY_MS)));
  const requested = new Date(dueAt.getTime() - WINDOW_DAYS * DAY_MS);
  return (
    <View className="gap-4 rounded-2xl border border-border p-5">
      <View className="flex-row items-start justify-between gap-3">
        <Text className="font-mono-bold text-sm tracking-[2px] text-text-muted">DELETES IN</Text>
        <Text className="font-mono text-base text-text-muted">{`${dayMonth(dueAt)}, ${dueAt.getFullYear()}`}</Text>
      </View>
      <View className="-mt-2 flex-row items-baseline gap-4">
        <Text className="font-mono-bold text-5xl leading-[56px] text-accent">{String(left)}</Text>
        <Text className="font-mono-bold text-xl text-text">{left === 1 ? 'day' : 'days'}</Text>
      </View>
      <View className="h-1.5 flex-row gap-0.5">
        <View testID="restore-elapsed" className="rounded-full bg-border" style={{ flexGrow: WINDOW_DAYS - left, flexBasis: 0 }} />
        <View testID="restore-left" className="rounded-full bg-accent" style={{ flexGrow: left, flexBasis: 0 }} />
      </View>
      <View className="flex-row justify-between gap-3">
        <Text className="font-mono text-sm text-text-muted">{`Requested ${dayMonth(requested)}`}</Text>
        <Text className="font-mono text-sm text-text-muted">30-day window</Text>
      </View>
    </View>
  );
}
