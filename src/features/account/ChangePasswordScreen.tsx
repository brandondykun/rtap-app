import { useFocusEffect, useRouter } from 'expo-router';
import { useCallback, useEffect, useRef, useState } from 'react';
import { BackHandler, Text, View } from 'react-native';

import { api } from '@/lib/api/client';
import { failureMessage } from '@/lib/api/errors';
import { useAccount } from '@/stores/account';

import { passwordStrength } from './password/strength';
import { request } from './request';
import { AuthButton } from './ui/AuthButton';
import { AuthField } from './ui/AuthField';
import { AuthScreen } from './ui/AuthScreen';
import { FormError } from './ui/FormError';
import { StrengthMeter } from './ui/StrengthMeter';

type FieldErrors = { current?: string; next?: string };

/**
 * Change password, in two steps so only one secure field is ever on screen (two make iOS reload the keyboard). Step 1:
 * the current password (with Forgot?) and CONTINUE, which sends nothing. Step 2: a new password with the strength meter
 * and UPDATE PASSWORD. Back from step 2 returns to step 1. This phone stays signed in (the server signs out the others),
 * and the screen says it worked before Done returns to Account.
 */
export function ChangePasswordScreen() {
  const router = useRouter();
  const email = useAccount((s) => s.user?.email ?? '');
  const [step, setStep] = useState<1 | 2>(1);
  /** True once the user has moved between steps: the field they land on takes focus (the first never does). */
  const [moved, setMoved] = useState(false);
  const [current, setCurrent] = useState('');
  const [next, setNext] = useState('');
  const [fieldErrors, setFieldErrors] = useState<FieldErrors>({});
  /** The last new password the server refused: it stays unrated and can't be sent again until it is changed. */
  const [refusedNext, setRefusedNext] = useState<string | null>(null);
  const [formError, setFormError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [done, setDone] = useState(false);

  const strength = passwordStrength(next, email);
  // A password the server refused shows no rating ("Good" beside its refusal), even while a retry is out; a different
  // password brings it back.
  const refused = next === refusedNext;
  const rated = next.length > 0 && !refused;
  const ready = strength.allowed && !refused;

  const goTo = (to: 1 | 2) => {
    setStep(to);
    setMoved(true);
  };
  const proceed = () => {
    if (current.length === 0) return;
    setFormError(null);
    goTo(2);
  };
  const back = () => {
    if (done) {
      router.back();
      return;
    }
    if (step === 2) {
      // Back works even while the update is out (a hung connection must not trap the screen); a late failure then
      // shows under Continue.
      setFormError(null);
      goTo(1);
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

  const submit = async () => {
    if (busy || !ready) return;
    setFieldErrors({});
    setFormError(null);
    setBusy(true);
    const result = await request(() => api.POST('/api/v1/me/change-password/', { body: { current_password: current, new_password: next } }));
    setBusy(false);
    if ('data' in result) {
      setCurrent('');
      setNext('');
      setDone(true);
      return;
    }
    const f = result.failure;
    if (f.kind === 'api' && f.fields.new_password) setRefusedNext(next);
    if (f.kind === 'api' && (f.fields.current_password || f.fields.new_password)) {
      setFieldErrors({ current: f.fields.current_password?.[0], next: f.fields.new_password?.[0] });
      // The wrong current password is fixed on step 1; the new one stays typed for when the user returns.
      if (f.fields.current_password) goTo(1);
    } else {
      setFormError(failureMessage(f));
    }
  };

  // Account and this screen are open under it: a reset there signs in again and returns to Account.
  const forgot = () => router.push({ pathname: '/account/forgot', params: { email, from: 'menu', screens: '2' } });

  const subtitle = (
    <View className="flex-row flex-wrap">
      <Text className="font-mono text-base leading-6 text-text-muted">{'Signed in as '}</Text>
      <Text className="font-mono-bold text-base leading-6 text-text">{email}</Text>
    </View>
  );

  return (
    <AuthScreen eyebrow="Account" title="Change password" subtitle={subtitle} onBack={back}>
      {done ? (
        <>
          <Text accessibilityLiveRegion="polite" className="font-mono text-base leading-6 text-success">
            Password changed. This phone stays signed in; your other phones were signed out.
          </Text>
          <AuthButton title="Done" variant="primary" icon="check" onPress={() => router.back()} />
        </>
      ) : step === 1 ? (
        <>
          <AuthField
            label="Current password"
            value={current}
            onChangeText={(text) => {
              setCurrent(text);
              setFieldErrors((e) => ({ ...e, current: undefined }));
            }}
            error={fieldErrors.current}
            secure
            labelAction={{ title: 'Forgot?', onPress: forgot }}
            textContentType="password"
            autoComplete="current-password"
            autoCapitalize="none"
            autoCorrect={false}
            autoFocus={moved}
            returnKeyType="go"
            submitBehavior="submit"
            onSubmitEditing={proceed}
          />
          <View className="gap-3">
            <AuthButton title="Continue" variant="primary" icon="arrow-right" onPress={proceed} disabled={current.length === 0} />
            <FormError message={formError} />
          </View>
        </>
      ) : (
        <>
          <View className="gap-2">
            <AuthField
              label="New password"
              value={next}
              onChangeText={(text) => {
                setNext(text);
                setFieldErrors((e) => ({ ...e, next: undefined }));
              }}
              error={fieldErrors.next}
              secure
              // Sign in's content type, one field at a time: iOS's one-time-code and new-password handling reload the keyboard.
              textContentType="password"
              autoComplete="new-password"
              autoCapitalize="none"
              autoCorrect={false}
              autoFocus={moved}
              returnKeyType="go"
              submitBehavior="submit"
              onSubmitEditing={() => void submit()}
            />
            {rated ? <StrengthMeter strength={strength} /> : null}
          </View>
          <View className="gap-3">
            <AuthButton title="Update password" variant="primary" icon="check" onPress={() => void submit()} disabled={!ready} busy={busy} />
            <FormError message={formError} />
          </View>
        </>
      )}
    </AuthScreen>
  );
}
