import { useRouter } from 'expo-router';
import { useRef, useState } from 'react';
import { Pressable, Text, View, type TextInput } from 'react-native';

import { Icon } from '@/components/ui/Icon';
import { api } from '@/lib/api/client';
import { failureMessage, type ApiFailure } from '@/lib/api/errors';
import { useTheme } from '@/theme/ThemeProvider';

import { afterSignIn, type SignInFrom } from './after-sign-in';
import { deviceLabel } from './device-label';
import { finish, request, WRONG_CREDENTIALS } from './request';
import { handOffRestorePassword } from './restore-handoff';
import { useCombineConfirm } from './use-combine-confirm';
import { AuthButton } from './ui/AuthButton';
import { AuthField } from './ui/AuthField';
import { DevAccountsDialog } from '@/features/dev/DevAccountsDialog';

import { AuthScreen, useAuthLandscape } from './ui/AuthScreen';
import { FormError } from './ui/FormError';

type FieldErrors = { email?: string; password?: string };

const isRecord = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);

/** When a pending-deletion account is deleted, from the 403's data; undefined if the server left it out. */
export function deletionDue(f: ApiFailure): string | undefined {
  if (f.kind !== 'api' || !isRecord(f.data)) return undefined;
  return typeof f.data.deletion_due_at === 'string' ? f.data.deletion_due_at : undefined;
}

/**
 * Sign in: email and password, Forgot?, SIGN IN, then the ways not to: Continue without an account and Create account.
 * From the welcome (first launch) it leads on to the missions; from the menu, back and Continue just close it. An
 * account scheduled for deletion opens Restore with the password handed over in memory.
 */
export function SignInScreen({ from }: { from: SignInFrom }) {
  const router = useRouter();
  const { colors } = useTheme();
  const landscape = useAuthLandscape();
  const passwordRef = useRef<TextInput>(null);
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [fieldErrors, setFieldErrors] = useState<FieldErrors>({});
  const [formError, setFormError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [devAccounts, setDevAccounts] = useState(false);
  const { confirm, dialog } = useCombineConfirm();

  /** Back, and Continue without an account: on to the missions from the welcome, closed from the menu. */
  const leave = () => (from === 'welcome' ? router.replace('/') : router.back());
  const back = () => (from === 'welcome' ? router.replace('/welcome') : router.back());

  const showFailure = (f: ApiFailure) => {
    if (f.kind === 'api' && f.code === 'invalid_credentials') return setFormError(WRONG_CREDENTIALS);
    if (f.kind === 'api' && (f.fields.email || f.fields.password)) {
      return setFieldErrors({ email: f.fields.email?.[0], password: f.fields.password?.[0] });
    }
    setFormError(failureMessage(f));
  };

  const submit = async () => {
    if (busy) return;
    const address = email.trim();
    const missing: FieldErrors = { email: address ? undefined : 'Enter your email.', password: password ? undefined : 'Enter your password.' };
    setFieldErrors(missing);
    setFormError(null);
    if (missing.email || missing.password) return;

    setBusy(true);
    const result = await request(() => api.POST('/api/v1/auth/login/', { body: { email: address, password, device_label: deviceLabel() } }));
    if ('data' in result) {
      await finish(() => afterSignIn(result.data, from, 1, confirm), setFormError);
      setBusy(false);
      return;
    }
    setBusy(false);
    const { failure } = result;
    if (failure.kind === 'api' && failure.code === 'account_pending_deletion') {
      handOffRestorePassword(password);
      const due = deletionDue(failure);
      router.push({ pathname: '/account/restore', params: { email: address, from, password: '1', ...(due ? { due } : null) } });
      return;
    }
    showFailure(failure);
  };

  const forgot = () => router.push({ pathname: '/account/forgot', params: { email: email.trim(), from, screens: '2' } });
  const register = () => router.push({ pathname: '/account/register', params: { from } });

  const createAccount = (
    <View className="flex-row flex-wrap items-center">
      <Text className="font-mono text-base text-text-muted">New to RTAP? </Text>
      <Pressable accessibilityRole="button" accessibilityLabel="Create account" onPress={register} hitSlop={8} className="active:opacity-60">
        <Text className="font-mono-bold text-base text-accent">Create account</Text>
      </Pressable>
    </View>
  );

  return (
    <AuthScreen
      eyebrow="Welcome back"
      title="Sign in"
      subtitle="Pick up where your team left off."
      onBack={back}
      aside={
        <>
          {createAccount}
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Continue without an account"
            onPress={leave}
            hitSlop={8}
            className="active:opacity-60 flex-row items-center gap-2 self-start">
            <Text className="font-mono-bold text-base text-text-body">Continue without an account</Text>
            <Icon name="arrow-right" size={18} color={colors['text-body']} />
          </Pressable>
        </>
      }
      footer={createAccount}>
      <AuthField
        label="Email"
        value={email}
        onChangeText={(text) => {
          setEmail(text);
          setFieldErrors((e) => ({ ...e, email: undefined }));
        }}
        error={fieldErrors.email}
        textContentType="emailAddress"
        autoComplete="email"
        keyboardType="email-address"
        autoCapitalize="none"
        autoCorrect={false}
        returnKeyType="next"
        submitBehavior="submit"
        onSubmitEditing={() => passwordRef.current?.focus()}
      />
      <AuthField
        ref={passwordRef}
        label="Password"
        value={password}
        onChangeText={(text) => {
          setPassword(text);
          setFieldErrors((e) => ({ ...e, password: undefined }));
        }}
        error={fieldErrors.password}
        secure
        textContentType="password"
        autoComplete="current-password"
        autoCapitalize="none"
        autoCorrect={false}
        returnKeyType="go"
        onSubmitEditing={() => void submit()}
        labelAction={{ title: 'Forgot?', onPress: forgot }}
      />
      <View className="gap-3">
        <AuthButton title="Sign in" variant="primary" onPress={() => void submit()} busy={busy} />
        <FormError message={formError} />
        {/* Dev builds only: fill in one of the test accounts. */}
        {__DEV__ ? <AuthButton title="Dev accounts" variant="secondary" onPress={() => setDevAccounts(true)} /> : null}
      </View>
      {landscape ? null : (
        <>
          <View className="flex-row items-center gap-4">
            <View className="h-px flex-1 bg-border" />
            <Text className="font-mono text-xs tracking-[2px] text-text-muted">OR</Text>
            <View className="h-px flex-1 bg-border" />
          </View>
          <AuthButton title="Continue without an account" variant="secondary" onPress={leave} />
        </>
      )}
      {dialog}
      {__DEV__ ? (
        <DevAccountsDialog
          visible={devAccounts}
          onClose={() => setDevAccounts(false)}
          onPick={(a) => {
            setDevAccounts(false);
            setEmail(a.email);
            setPassword(a.password);
            setFieldErrors({});
          }}
        />
      ) : null}
    </AuthScreen>
  );
}
