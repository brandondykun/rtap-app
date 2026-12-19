import { useRouter } from 'expo-router';
import { useState } from 'react';
import { Text, View } from 'react-native';

import { api } from '@/lib/api/client';
import { failureMessage } from '@/lib/api/errors';
import { useAccount } from '@/stores/account';
import { useMenu } from '@/stores/menu';
import { useToast } from '@/stores/toast';

import { request } from './request';
import { AuthButton } from './ui/AuthButton';
import { AuthField } from './ui/AuthField';
import { AuthScreen, useAuthLandscape } from './ui/AuthScreen';
import { FormError } from './ui/FormError';

/** Shown on the map once the account is scheduled for deletion. */
export const ACCOUNT_DELETED = 'Account deleted. Sign in within 30 days to restore it.';

type Step = { key: string; title: string; tone: 'danger' | 'accent' | 'muted'; text: string; short: string };

const STEPS: readonly Step[] = [
  {
    key: 'today',
    title: 'TODAY',
    tone: 'danger',
    text: "You're signed out everywhere and your account is deactivated.",
    short: "You're signed out everywhere and the account is deactivated.",
  },
  { key: 'next', title: 'NEXT 30 DAYS', tone: 'accent', text: 'Changed your mind? Sign back in to restore everything.', short: 'Sign back in to restore everything.' },
  {
    key: 'after',
    title: 'AFTER 30 DAYS',
    tone: 'muted',
    text: 'Your account is permanently deleted. Maps on this device are kept.',
    short: 'The account is permanently deleted. Maps on this device are kept.',
  },
];

const TONE = {
  danger: { text: 'text-danger', ring: 'border-danger' },
  accent: { text: 'text-accent', ring: 'border-accent' },
  muted: { text: 'text-text-muted', ring: 'border-text-muted' },
} as const;

/** What deleting does over time: a ring for each step on a line, its title in the step's color, then what happens. */
function Timeline({ compact }: { compact: boolean }) {
  return (
    <View testID="delete-timeline" className="gap-4 rounded-2xl border border-danger-card-border bg-danger-card p-5">
      {STEPS.map((step, i) => (
        <View key={step.key} className="flex-row gap-3">
          <View className="items-center">
            <View className={`mt-0.5 h-4 w-4 rounded-full border-2 ${TONE[step.tone].ring}`} />
            {i < STEPS.length - 1 ? <View className="-mb-4 mt-1 w-px flex-1 bg-border" /> : null}
          </View>
          <View className="shrink gap-1">
            <Text className={`font-mono-bold text-xs tracking-[2px] ${TONE[step.tone].text}`}>{step.title}</Text>
            <Text className="font-mono text-base leading-6 text-text">{compact ? step.short : step.text}</Text>
          </View>
        </View>
      ))}
    </View>
  );
}

/**
 * Delete account: what happens (signed out everywhere today, 30 days to sign back in and restore, then deleted; maps on
 * this phone are kept), the password, DELETE ACCOUNT and KEEP MY ACCOUNT. Deleting signs this phone out and returns to
 * the map with a toast. Local missions, items and the callsign are left as they are. `screens` is how many screens
 * deleting closes: Delete and Account (2), or Delete alone over the Terms gate (1).
 */
export function DeleteAccountScreen({ screens = 2 }: { screens?: number }) {
  const router = useRouter();
  const landscape = useAuthLandscape();
  const email = useAccount((s) => s.user?.email ?? '');
  const [password, setPassword] = useState('');
  const [passwordError, setPasswordError] = useState<string | null>(null);
  const [formError, setFormError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const submit = async () => {
    if (busy || !password) return;
    setPasswordError(null);
    setFormError(null);
    setBusy(true);
    const result = await request(() => api.POST('/api/v1/me/delete/', { body: { password } }));
    if ('data' in result) {
      // The server has ended every session: forget this one on the phone, then close Delete (and Account under it) over the map.
      await useAccount.getState().signOut();
      useMenu.getState().closeMenu();
      router.dismiss(screens);
      useToast.getState().show(ACCOUNT_DELETED, 'info');
      return;
    }
    setBusy(false);
    const f = result.failure;
    if (f.kind === 'api' && f.fields.password) setPasswordError(f.fields.password[0]);
    else setFormError(failureMessage(f));
  };

  const address = <Text className="font-mono-bold text-base leading-6 text-text">{email}</Text>;

  return (
    <AuthScreen
      tone="warning"
      topTitle="Delete account"
      eyebrow="Danger zone"
      title="Delete account"
      subtitle={address}
      aside={
        <>
          {address}
          <View className="mt-2">
            <Timeline compact />
          </View>
        </>
      }
      onBack={() => router.back()}>
      {landscape ? null : <Timeline compact={false} />}
      <AuthField
        label="Enter password to confirm"
        value={password}
        onChangeText={(text) => {
          setPassword(text);
          setPasswordError(null);
        }}
        error={passwordError}
        secure
        textContentType="password"
        autoComplete="current-password"
        autoCapitalize="none"
        autoCorrect={false}
        returnKeyType="go"
        onSubmitEditing={() => void submit()}
      />
      <View className="gap-3">
        <AuthButton title="Delete account" variant="danger" icon="trash-can-outline" onPress={() => void submit()} disabled={!password} busy={busy} />
        <FormError message={formError} />
        <AuthButton title="Keep my account" variant="secondary" onPress={() => router.back()} />
      </View>
    </AuthScreen>
  );
}
