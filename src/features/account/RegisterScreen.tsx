import { useRouter } from 'expo-router';
import { useEffect, useRef, useState } from 'react';
import { Linking, Pressable, Text, View, type TextInput } from 'react-native';

import { Icon } from '@/components/ui/Icon';
import { api } from '@/lib/api/client';
import { failureMessage, type ApiFailure } from '@/lib/api/errors';
import { CALLSIGN_MAX, CALLSIGN_RULE, normalizeCallsign } from '@/lib/identity/callsign';
import { usePhoneAccounts } from '@/stores/phone-accounts';
import { useProfile } from '@/stores/profile';
import { useTheme } from '@/theme/ThemeProvider';

import type { SignInFrom } from './after-sign-in';
import { deviceLabel } from './device-label';
import { PRIVACY_URL, TERMS_URL } from './links';
import { passwordStrength } from './password/strength';
import { keepSignIn } from './phone-switch';
import { finish, request } from './request';
import { deletionDue } from './SignInScreen';
import { AuthButton } from './ui/AuthButton';
import { AuthField } from './ui/AuthField';
import { AuthScreen } from './ui/AuthScreen';
import { FormError } from './ui/FormError';
import { StrengthMeter } from './ui/StrengthMeter';

type FieldErrors = { email?: string; password?: string };

const EMAIL_TAKEN = 'That email already has an account.';
const looksLikeEmail = (s: string) => /^\S+@\S+\.\S+$/.test(s);

/** Opens a website page; a phone with no browser to open it just does nothing. */
const open = (url: string) => void Linking.openURL(url).catch(() => {});

/** The "Updated <date>" of the current Terms and Privacy Policy, fetched once; a date that can't be fetched is null. */
function useLegalDates(): { terms: string | null; privacy: string | null } {
  const [dates, setDates] = useState<{ terms: string | null; privacy: string | null }>({ terms: null, privacy: null });
  useEffect(() => {
    let live = true;
    (['terms', 'privacy'] as const).forEach(async (kind) => {
      const result = await request(() => api.GET('/api/v1/legal/{kind}/', { params: { path: { kind } } }));
      if (live && 'data' in result && result.data?.version) setDates((d) => ({ ...d, [kind]: result.data.version }));
    });
    return () => {
      live = false;
    };
  }, []);
  return dates;
}

/**
 * Create account: email, password with the strength meter (its eye shows what was typed; no confirm field, the owner's
 * choice), the Terms and Privacy Policy checkbox, CREATE ACCOUNT. The account signs in unconfirmed and goes on to Confirm email. An account scheduled
 * for deletion opens Restore, which asks for that account's password. A callsign is required: the field starts with the
 * device's, and on the first account on the device what is sent becomes the device's callsign too.
 * Opened from Sign in, which stays under it: its "Sign in" link goes back to it.
 */
export function RegisterScreen({ from }: { from: SignInFrom }) {
  const router = useRouter();
  const { colors } = useTheme();
  const legal = useLegalDates();
  const passwordRef = useRef<TextInput>(null);
  const callsignRef = useRef<TextInput>(null);
  // Read once: saving the new account adds it to the list, and nothing on screen may change while it does.
  const [firstOnDevice] = useState(() => usePhoneAccounts.getState().accounts.length === 0);
  const [callsign, setCallsign] = useState(() => useProfile.getState().callsign ?? '');
  const chosenCallsign = normalizeCallsign(callsign);
  const callsignInvalid = callsign.trim() !== '' && chosenCallsign === null;
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [agreed, setAgreed] = useState(false);
  const [fieldErrors, setFieldErrors] = useState<FieldErrors>({});
  /** The last password the server refused: it stays unrated and can't be sent again until it is changed. */
  const [refusedPassword, setRefusedPassword] = useState<string | null>(null);
  const [formError, setFormError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const address = email.trim();
  const strength = passwordStrength(password, address);
  // A password the server refused shows no rating ("Good" beside its refusal), even while a retry is out; a different
  // password brings it back.
  const refused = password === refusedPassword;
  const rated = password.length > 0 && !refused;
  const ready = looksLikeEmail(address) && strength.allowed && !refused && agreed && chosenCallsign !== null;

  const showFailure = (f: ApiFailure) => {
    if (f.kind === 'api' && (f.code === 'email_taken' || f.fields.email || f.fields.password)) {
      const emailError = f.fields.email?.[0] ?? (f.code === 'email_taken' ? EMAIL_TAKEN : undefined);
      if (f.fields.password) setRefusedPassword(password);
      if (emailError || f.fields.password) return setFieldErrors({ email: emailError, password: f.fields.password?.[0] });
    }
    setFormError(failureMessage(f));
  };

  const submit = async () => {
    if (busy || !ready || chosenCallsign === null) return;
    setFieldErrors({});
    setFormError(null);
    setBusy(true);
    const body = {
      email: address,
      password,
      accepted_terms: true as const,
      preferred_callsign: chosenCallsign,
      device_label: deviceLabel(),
    };
    const result = await request(() => api.POST('/api/v1/auth/register/', { body }));
    if ('data' in result) {
      // Signed in, unconfirmed. Create account takes Sign in's place under Confirm email: two account screens open.
      // A new account on a phone that has another opens its own (empty) missions; Confirm email then ends on the list.
      await finish(async () => {
        // The first account keeps the device's missions and callsign: the callsign chosen here is the device's from now.
        if (firstOnDevice) useProfile.getState().setCallsign(chosenCallsign);
        const { switched } = await keepSignIn(result.data);
        router.replace({ pathname: '/account/confirm', params: { from, screens: '2', ...(switched ? { switched: '1' } : null) } });
      }, setFormError);
      setBusy(false);
      return;
    }
    setBusy(false);
    const { failure } = result;
    if (failure.kind === 'api' && failure.code === 'account_pending_deletion') {
      // Sign in, Create account and Restore: three. The password just typed was for a new account, so none goes along.
      const due = deletionDue(failure);
      router.push({ pathname: '/account/restore', params: { email: address, from, screens: '3', ...(due ? { due } : null) } });
      return;
    }
    showFailure(failure);
  };

  const signIn = (
    <View className="flex-row flex-wrap items-center">
      <Text className="font-mono text-base text-text-muted">Already have an account? </Text>
      <Pressable accessibilityRole="button" accessibilityLabel="Sign in" onPress={() => router.back()} hitSlop={8} className="active:opacity-60">
        <Text className="font-mono-bold text-base text-accent">Sign in</Text>
      </Pressable>
    </View>
  );

  const updated = (date: string | null) => (date ? <Text className="text-text-muted">{` (Updated ${date})`}</Text> : null);

  return (
    <AuthScreen
      eyebrow="Join the team"
      title="Create account"
      subtitle="Set up your account and get on the map."
      onBack={() => router.back()}
      aside={signIn}
      footer={signIn}>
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
        onSubmitEditing={() => callsignRef.current?.focus()}
      />
    <AuthField
        ref={callsignRef}
        label="Callsign"
        value={callsign}
        onChangeText={setCallsign}
        error={callsignInvalid ? CALLSIGN_RULE : null}
        hint="What your team sees on this account."
        placeholder="e.g. VIPER 6"
        autoCapitalize="characters"
        autoCorrect={false}
        maxLength={CALLSIGN_MAX + 4}
        returnKeyType="next"
        submitBehavior="submit"
        onSubmitEditing={() => passwordRef.current?.focus()}
      />
      <View className="gap-2">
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
          textContentType="newPassword"
          autoComplete="new-password"
          autoCapitalize="none"
          autoCorrect={false}
          returnKeyType="go"
          onSubmitEditing={() => void submit()}
        />
        {rated ? <StrengthMeter strength={strength} /> : null}
      </View>
      {/* Room above and below so the agreement stands apart from the password and the button; the box centres on
          the text (a single line in portrait). */}
      <View className="flex-row items-center gap-3 py-3">
        <Pressable
          accessibilityRole="checkbox"
          accessibilityLabel="I agree to the Terms and Privacy Policy"
          accessibilityState={{ checked: agreed }}
          onPress={() => setAgreed((a) => !a)}
          // A 22 pt box with a 44 pt tap target.
          hitSlop={11}
          className={`active:opacity-60 h-[22px] w-[22px] items-center justify-center rounded-md border ${agreed ? 'border-accent bg-accent' : 'border-border bg-surface-input'}`}>
          {agreed ? <Icon name="check" size={16} color={colors['on-accent']} /> : null}
        </Pressable>
        <Text className="shrink font-mono text-base text-text-muted">
          {'I agree to the '}
          <Text accessibilityRole="link" accessibilityLabel="Terms" onPress={() => open(TERMS_URL)} className="text-accent">
            Terms
          </Text>
          {updated(legal.terms)}
          {' and '}
          <Text accessibilityRole="link" accessibilityLabel="Privacy Policy" onPress={() => open(PRIVACY_URL)} className="text-accent">
            Privacy Policy
          </Text>
          {updated(legal.privacy)}
        </Text>
      </View>
      <View className="gap-3">
        <AuthButton title="Create account" variant="primary" onPress={() => void submit()} disabled={!ready} busy={busy} />
        <FormError message={formError} />
      </View>
    </AuthScreen>
  );
}
