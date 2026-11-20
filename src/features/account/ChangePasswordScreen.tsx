import { useRouter } from 'expo-router';
import { useRef, useState } from 'react';
import { Text, View, type TextInput } from 'react-native';

import { api } from '@/lib/api/client';
import { failureMessage } from '@/lib/api/errors';
import { useAccount } from '@/stores/account';

import { passwordStrength } from './password/strength';
import { request } from './request';
import { AuthButton } from './ui/AuthButton';
import { AuthField, NO_IOS_PASSWORD_AUTOFILL } from './ui/AuthField';
import { AuthScreen, useAuthLandscape } from './ui/AuthScreen';
import { FormError } from './ui/FormError';
import { StrengthMeter } from './ui/StrengthMeter';

type FieldErrors = { current?: string; next?: string };

/**
 * Change password: the current password (with Forgot?), a new one with the strength meter, UPDATE PASSWORD. This phone
 * stays signed in (the server signs out the others), and the screen says it worked before Done returns to Account.
 */
export function ChangePasswordScreen() {
  const router = useRouter();
  const landscape = useAuthLandscape();
  const email = useAccount((s) => s.user?.email ?? '');
  const nextRef = useRef<TextInput>(null);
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
  const ready = current.length > 0 && strength.allowed && !refused;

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
    <AuthScreen eyebrow="Account" title="Change password" subtitle={subtitle} onBack={() => router.back()}>
      {done ? (
        <>
          <Text accessibilityLiveRegion="polite" className="font-mono text-base leading-6 text-success">
            Password changed. This phone stays signed in; your other phones were signed out.
          </Text>
          <AuthButton title="Done" variant="primary" icon="check" onPress={() => router.back()} />
        </>
      ) : (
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
            {...NO_IOS_PASSWORD_AUTOFILL}
            autoComplete="current-password"
            autoCapitalize="none"
            autoCorrect={false}
            returnKeyType="next"
            submitBehavior="submit"
            onSubmitEditing={() => nextRef.current?.focus()}
          />
          <View className="gap-2">
            <AuthField
              ref={nextRef}
              label="New password"
              value={next}
              onChangeText={(text) => {
                setNext(text);
                setFieldErrors((e) => ({ ...e, next: undefined }));
              }}
              error={fieldErrors.next}
              secure
              trailing={landscape && rated ? <StrengthMeter strength={strength} /> : undefined}
              {...NO_IOS_PASSWORD_AUTOFILL}
              autoComplete="new-password"
              autoCapitalize="none"
              autoCorrect={false}
              returnKeyType="go"
              onSubmitEditing={() => void submit()}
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
            <AuthButton title="Update password" variant="primary" icon="check" onPress={() => void submit()} disabled={!ready} busy={busy} />
            <FormError message={formError} />
          </View>
        </>
      )}
    </AuthScreen>
  );
}
