import { useFocusEffect, useRouter } from 'expo-router';
import { useCallback, useEffect, useRef, useState } from 'react';
import { BackHandler, Pressable, Text, View } from 'react-native';

import { api } from '@/lib/api/client';
import { failureMessage, type ApiFailure } from '@/lib/api/errors';

import { afterSignIn, type SignInFrom } from './after-sign-in';
import { deviceLabel } from './device-label';
import { passwordStrength } from './password/strength';
import { finish, request } from './request';
import { AuthButton } from './ui/AuthButton';
import { AuthField } from './ui/AuthField';
import { AuthScreen, useAuthLandscape } from './ui/AuthScreen';
import { CodeInput } from './ui/CodeInput';
import { FormError } from './ui/FormError';
import { StrengthMeter } from './ui/StrengthMeter';

const CODE_LENGTH = 6;
/** The server's wait between codes. */
const RESEND_SECONDS = 60;
const WRONG_CODE = "That code didn't work.";
/** Shown whether or not the address has an account: the server never says. */
export const CODE_SENT = 'If that email has an account, we sent a code.';

type Props = {
  /** The address typed on Sign in (or Restore), if any. */
  email?: string;
  from: SignInFrom;
  /** How many account screens are open, this one included: Sign in under it is 2 (the default), Sign in and Restore 3. */
  screens?: number;
};

/**
 * Forgot password, one route in two steps. Step 1: the email, SEND CODE (the same answer whether or not the address has
 * an account). Step 2: the emailed code and a new password with the strength meter, RESET PASSWORD, which signs in on
 * this phone (and restores an account scheduled for deletion). Back from step 2 returns to step 1.
 */
export function ForgotPasswordScreen({ email: initialEmail = '', from, screens = 2 }: Props) {
  const router = useRouter();
  const landscape = useAuthLandscape();
  const [step, setStep] = useState<1 | 2>(1);
  const [email, setEmail] = useState(initialEmail);
  const [code, setCode] = useState('');
  const [password, setPassword] = useState('');
  const [emailError, setEmailError] = useState<string | null>(null);
  const [codeError, setCodeError] = useState<string | null>(null);
  const [passwordError, setPasswordError] = useState<string | null>(null);
  /** The last password the server refused: it stays unrated and can't be sent again until it is changed. */
  const [refusedPassword, setRefusedPassword] = useState<string | null>(null);
  const [formError, setFormError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [resending, setResending] = useState(false);
  const [wait, setWait] = useState(0);

  const address = email.trim();
  const strength = passwordStrength(password, address);
  // A password the server refused shows no rating ("Good" beside its refusal), even while a retry is out; a different
  // password brings it back.
  const refused = password === refusedPassword;
  const rated = password.length > 0 && !refused;
  const ready = code.length === CODE_LENGTH && strength.allowed && !refused;

  const waiting = wait > 0;
  useEffect(() => {
    if (!waiting) return;
    const id = setInterval(() => setWait((w) => Math.max(0, w - 1)), 1000);
    return () => clearInterval(id);
  }, [waiting]);

  const back = () => {
    if (step === 2) {
      setStep(1);
      setFormError(null);
      return;
    }
    router.back();
  };
  // Android's back button does what the arrow does (the edge swipe is off for this screen).
  const backRef = useRef(back);
  useEffect(() => {
    backRef.current = back;
  });
  useFocusEffect(
    useCallback(() => {
      const sub = BackHandler.addEventListener('hardwareBackPress', () => {
        backRef.current();
        return true;
      });
      return () => sub.remove();
    }, []),
  );

  /** Back to Sign in, which is the bottom of the screens this one was reached through. */
  const signIn = () => router.dismiss(Math.max(1, screens - 1));

  const startWait = (f?: ApiFailure) => setWait(f?.kind === 'rate_limited' ? f.waitSeconds : RESEND_SECONDS);

  const sendCode = async () => {
    if (busy) return;
    setFormError(null);
    setEmailError(address ? null : 'Enter your email.');
    if (!address) return;
    setBusy(true);
    const result = await request(() => api.POST('/api/v1/auth/password/forgot/', { body: { email: address } }));
    if ('data' in result) {
      setCode('');
      setStep(2);
      startWait();
    } else if (result.failure.kind === 'api' && result.failure.fields.email) {
      setEmailError(result.failure.fields.email[0]);
    } else {
      setFormError(failureMessage(result.failure));
    }
    setBusy(false);
  };

  const resend = async () => {
    if (resending || waiting) return;
    setFormError(null);
    setResending(true);
    const result = await request(() => api.POST('/api/v1/auth/password/forgot/', { body: { email: address } }));
    if ('data' in result) startWait();
    else if (result.failure.kind === 'rate_limited') startWait(result.failure);
    else setFormError(failureMessage(result.failure));
    setResending(false);
  };

  const reset = async () => {
    if (busy || !ready) return;
    setFormError(null);
    setCodeError(null);
    setPasswordError(null);
    setBusy(true);
    const result = await request(() =>
      api.POST('/api/v1/auth/password/reset/', { body: { email: address, code, new_password: password, device_label: deviceLabel() } }),
    );
    if ('data' in result) {
      // Signed in; the screens it was reached through are still open under it.
      await finish(() => afterSignIn(result.data, from, screens), setFormError);
    } else {
      const f = result.failure;
      if (f.kind === 'api' && f.code === 'invalid_code') {
        setCode('');
        setCodeError(WRONG_CODE);
      } else if (f.kind === 'api' && f.fields.new_password) {
        setPasswordError(f.fields.new_password[0]);
        setRefusedPassword(password);
      } else {
        setFormError(failureMessage(f));
        if (f.kind === 'rate_limited') startWait(f);
      }
    }
    setBusy(false);
  };

  const signInLink = (
    <View className="flex-row flex-wrap items-center">
      <Text className="font-mono text-base text-text-muted">Remembered it? </Text>
      <Pressable accessibilityRole="button" accessibilityLabel="Sign in" onPress={signIn} hitSlop={8} className="active:opacity-60">
        <Text className="font-mono-bold text-base text-accent">Sign in</Text>
      </Pressable>
    </View>
  );

  const resendTitle = waiting ? `Resend in ${wait} s` : 'Resend code';
  const resendLink = (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={resendTitle}
      accessibilityState={{ disabled: waiting || resending }}
      disabled={waiting || resending}
      onPress={() => void resend()}
      hitSlop={8}
      className="active:opacity-60">
      <Text className={`font-mono-bold text-base ${waiting ? 'text-text-muted' : 'text-accent'}`}>{resendTitle}</Text>
    </Pressable>
  );

  if (step === 1) {
    return (
      <AuthScreen
        eyebrow="Account recovery"
        title="Forgot password"
        subtitle="Enter your account email and we'll send you a 6-digit code to reset it."
        onBack={back}
        aside={
          <>
            <Text className="font-mono text-base leading-7 text-text-muted">{"We'll email you a 6-digit code to reset it."}</Text>
            {signInLink}
          </>
        }
        footer={signInLink}>
        <AuthField
          label="Email"
          value={email}
          onChangeText={(text) => {
            setEmail(text);
            setEmailError(null);
          }}
          error={emailError}
          textContentType="emailAddress"
          autoComplete="email"
          keyboardType="email-address"
          autoCapitalize="none"
          autoCorrect={false}
          returnKeyType="send"
          onSubmitEditing={() => void sendCode()}
        />
        <View className="gap-3">
          <AuthButton title="Send code" variant="primary" icon="arrow-right" onPress={() => void sendCode()} busy={busy} />
          <FormError message={formError} />
        </View>
      </AuthScreen>
    );
  }

  const sentTo = (
    <View className="gap-1">
      <Text className="font-mono text-base leading-6 text-text-muted">Enter the code sent to</Text>
      <View className="flex-row flex-wrap items-center gap-x-2">
        <Text className="shrink font-mono-bold text-base leading-6 text-text">{address}</Text>
        {landscape ? (
          <>
            <Text className="font-mono text-base text-text-muted">·</Text>
            {resendLink}
          </>
        ) : null}
      </View>
      {landscape ? null : <Text className="font-mono text-base leading-6 text-text-muted">and choose a new password.</Text>}
    </View>
  );

  return (
    <AuthScreen eyebrow="Account recovery" title="Reset password" subtitle={sentTo} aside={landscape ? sentTo : undefined} onBack={back} footer={signInLink}>
      <Text className="font-mono text-base leading-6 text-text-muted">{CODE_SENT}</Text>
      <View className="gap-2">
        <View className="flex-row items-center justify-between gap-4">
          <Text className="font-mono-bold text-xs tracking-[2px] text-text-muted">CODE</Text>
          {landscape ? null : resendLink}
        </View>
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
      <View className="gap-2">
        <AuthField
          label="New password"
          value={password}
          onChangeText={(text) => {
            setPassword(text);
            setPasswordError(null);
          }}
          error={passwordError}
          secure
          trailing={landscape && rated ? <StrengthMeter strength={strength} /> : undefined}
          textContentType="newPassword"
          autoComplete="new-password"
          autoCapitalize="none"
          autoCorrect={false}
          returnKeyType="go"
          onSubmitEditing={() => void reset()}
        />
        {rated ? (
          landscape ? (
            strength.reason ? <Text className="font-mono text-sm text-danger">{strength.reason}</Text> : null
          ) : (
            <StrengthMeter strength={strength} />
          )
        ) : null}
      </View>
      <View className="gap-3">
        <AuthButton title="Reset password" variant="primary" icon="arrow-right" onPress={() => void reset()} disabled={!ready} busy={busy} />
        <FormError message={formError} />
      </View>
    </AuthScreen>
  );
}
