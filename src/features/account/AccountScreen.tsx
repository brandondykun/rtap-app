import * as Clipboard from 'expo-clipboard';
import { useRouter } from 'expo-router';
import { Fragment, useEffect, useRef, useState, type ReactNode } from 'react';
import { ActivityIndicator, Pressable, Text, View } from 'react-native';

import { Icon, type IconName } from '@/components/ui/Icon';
import { PageTopButton } from '@/components/ui/PageChrome';
import { useCallsignDraft } from '@/features/profile/use-callsign-draft';
import { api } from '@/lib/api/client';
import { failureMessage } from '@/lib/api/errors';
import { CALLSIGN_DEFAULT_LINE } from '@/features/sharing/messages';
import { CALLSIGN_MAX } from '@/lib/identity/callsign';
import { useAccount } from '@/stores/account';
import { useMenu } from '@/stores/menu';
import { useProfile } from '@/stores/profile';
import { useTheme } from '@/theme/ThemeProvider';

import { callsignRefusal, saveCallsign } from './callsign-sync';
import { nameAndRank } from './name-and-rank';
import { refreshMe } from './refresh-me';
import { request } from './request';
import { activeSubscription, subscriptionText } from './subscription';
import { AuthButton } from './ui/AuthButton';
import { AuthField } from './ui/AuthField';
import { AuthScreen, useAuthLandscape } from './ui/AuthScreen';
import { FormError } from './ui/FormError';

/** How long Copy shows Copied. */
const COPIED_MS = 2000;

/**
 * Account: the callsign (edited in its card by the same rules as in Settings); the email, CONFIRMED or a Confirm action;
 * the public ID with Copy; the subscription (Team until its end, else No subscription); Change password, Sign out and Delete account. Opening it refreshes
 * the user from the server; offline it shows the one stored on the phone. Nothing here touches the maps on this phone.
 */
export function AccountScreen() {
  const router = useRouter();
  const user = useAccount((s) => s.user);

  // Opening Account answers the one-time accounts note.
  useEffect(() => {
    useAccount.getState().answerAccountsNote();
  }, []);

  // The stored user is shown at once; the server's, when it answers, replaces it (see refreshMe).
  useEffect(() => {
    void refreshMe();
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

const SUBTITLE = 'Your maps stay on this device when you sign out.';

function SignedIn({ user }: { user: User }) {
  const router = useRouter();
  const { colors } = useTheme();
  const landscape = useAuthLandscape();
  const storedCallsign = useProfile((s) => s.callsign);
  // Held here, not in the card, so an edit survives the card moving sides when the phone turns.
  const callsign = useCallsignDraft(saveCallsign);
  const [editing, setEditing] = useState(false);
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

  /** Saves the edit (closing the field) unless it breaks the callsign rule or empties it, which then shows under the field. */
  const saveEdit = () => {
    if (callsign.commit()) setEditing(false);
  };
  const cancelEdit = () => {
    callsign.cancel();
    setEditing(false);
  };

  const callsignCard = (
    <View testID="callsign-card" className="rounded-2xl border border-border bg-surface-sunken p-4">
      {editing ? (
        <View className="gap-3">
          <AuthField
            label="Callsign"
            placeholder="e.g. VIPER 6"
            value={callsign.text}
            onChangeText={callsign.change}
            onSubmitEditing={saveEdit}
            error={callsign.invalid ? callsignRefusal(callsign.text, true) : null}
            autoFocus
            autoCapitalize="characters"
            autoCorrect={false}
            textContentType="none"
            autoComplete="off"
            maxLength={CALLSIGN_MAX + 4}
            returnKeyType="done"
          />
          <View className="flex-row flex-wrap justify-end gap-2">
            <CardButton title="Cancel" icon="close" onPress={cancelEdit} />
            <CardButton title="Save" accessibilityLabel="Save callsign" icon="check" onPress={saveEdit} />
          </View>
        </View>
      ) : (
        <View className="flex-row flex-wrap items-center justify-between gap-x-3 gap-y-2">
          <View className="min-w-32 shrink grow gap-1">
            <Label>Callsign</Label>
            {storedCallsign ? (
              <Text className="font-mono-bold text-2xl leading-8 text-text">{storedCallsign}</Text>
            ) : (
              <Text className="font-mono text-base leading-8 text-text-muted">Not set</Text>
            )}
          </View>
          <CardButton title="Edit" accessibilityLabel="Edit callsign" icon="pencil-outline" onPress={() => setEditing(true)} />
        </View>
      )}
      {editing && callsign.invalid ? null : (
        <>
          <View className="my-3 h-px bg-border" />
          <Text className="font-mono text-sm text-text-muted">{CALLSIGN_DEFAULT_LINE}</Text>
        </>
      )}
    </View>
  );

  const emailAction = user.email_confirmed ? (
    <View className="flex-row items-center gap-1.5 rounded-lg border border-success px-2.5 py-1">
      <Icon name="check" size={14} color={colors.success} />
      <Text className="font-mono-bold text-xs tracking-[2px] text-success">CONFIRMED</Text>
    </View>
  ) : (
    <CardButton title="Confirm" accessibilityLabel="Confirm email" icon="email-check-outline" tone="accent" busy={confirming} onPress={() => void confirm()} />
  );

  const [now] = useState(Date.now);
  const subscription = subscriptionText(activeSubscription(user, now), now);
  const nameLine = nameAndRank(user);
  const copyLabel = copied ? 'Copied' : 'Copy public ID';
  const details = (
    <View testID="account-details" className="overflow-hidden rounded-2xl border border-border bg-surface-sunken">
      {[
        <Detail key="email" label={<Label>Email</Label>} action={emailAction}>
          <Text className="font-mono text-base text-text">{user.email}</Text>
          {user.email_confirmed ? null : <Text className="font-mono text-sm text-text-muted">Not confirmed yet.</Text>}
          <FormError message={confirmError} />
        </Detail>,
        <Detail
          key="id"
          // Landscape: the hint follows the label, on its line.
          label={<Label hint={landscape ? 'teammates use it to find you' : undefined}>Public ID</Label>}
          action={<CardButton title={copied ? 'Copied' : 'Copy'} accessibilityLabel={copyLabel} icon={copied ? 'check' : 'content-copy'} onPress={() => void copy()} />}>
          <Text className="font-mono-bold text-base text-text">{user.public_id}</Text>
          {landscape ? null : <Text className="font-mono text-sm text-text-muted">Teammates use it to find you.</Text>}
        </Detail>,
        <Detail
          key="name"
          label={<Label>Name and rank</Label>}
          action={<CardButton title="Edit" accessibilityLabel="Edit name and rank" icon="pencil-outline" onPress={() => router.push('/account/name')} />}>
          {nameLine ? <Text className="font-mono text-base text-text">{nameLine}</Text> : <Text className="font-mono text-base text-text-muted">Add your name and rank</Text>}
        </Detail>,
        <Detail key="sub" label={<Label>Subscription</Label>}>
          <Text className="font-mono text-base text-text">{subscription.title}</Text>
          {subscription.detail ? <Text className="font-mono text-sm text-text-muted">{subscription.detail}</Text> : null}
        </Detail>,
      ].map((row, i) => (
        <Fragment key={row.key}>
          {i > 0 ? <View className="h-px bg-border" /> : null}
          {row}
        </Fragment>
      ))}
    </View>
  );

  // Your QR code opens in its sheet, from the top right, as the mission code does on Team.
  const codeButton = <PageTopButton icon="qrcode" label="Show my code" onPress={() => router.push('/account/code')} />;

  const actions = (
    <View testID="account-actions" className="overflow-hidden rounded-2xl border border-border bg-surface-sunken">
      <ActionRow title="Change password" icon="lock-outline" chevron onPress={() => router.push('/account/change-password')} />
      <View className="h-px bg-border" />
      <ActionRow title="Sign out" icon="logout" busy={signingOut} onPress={() => void signOut()} />
    </View>
  );

  const deleteButton = (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel="Delete account"
      onPress={() => router.push('/account/delete')}
      hitSlop={8}
      className="active:opacity-60 min-h-12 flex-row items-center justify-center gap-2 self-center px-4">
      <Icon name="trash-can-outline" size={20} color={colors.danger} />
      <Text className="font-mono-bold text-sm tracking-[2px] text-danger">DELETE ACCOUNT</Text>
    </Pressable>
  );

  if (landscape) {
    // The left half: the subtitle and the callsign card, in the RTAP mark's place. The right: details, actions, Delete.
    return (
      <AuthScreen
        eyebrow="Signed in"
        title="Account"
        mark={false}
        aside={
          <>
            <Text className="font-mono text-base leading-6 text-text-muted">{SUBTITLE}</Text>
            <View className="mt-3">{callsignCard}</View>
          </>
        }
        onBack={() => router.back()}
        topRight={codeButton}>
        <View className="gap-3">
          {details}
          {actions}
        </View>
        {deleteButton}
      </AuthScreen>
    );
  }
  return (
    <AuthScreen eyebrow="Signed in" title="Account" subtitle={SUBTITLE} onBack={() => router.back()} topRight={codeButton} footer={deleteButton}>
      <View className="gap-3">
        {callsignCard}
        {details}
        {actions}
      </View>
    </AuthScreen>
  );
}

/** A card's label: small tracked capitals, muted; a hint after it, on its line, in plain muted text (wrapping). */
function Label({ children, hint }: { children: string; hint?: string }) {
  return (
    <Text className="font-mono-bold text-xs tracking-[2px] text-text-muted">
      {children.toUpperCase()}
      {hint ? <Text className="font-mono tracking-normal">{` · ${hint}`}</Text> : null}
    </Text>
  );
}

/**
 * The cards' small outlined button (Edit, Copy, Save, Cancel): an amber icon and its title in white. `accent` (Confirm)
 * has an amber outline and title, the one action the account still asks for.
 */
function CardButton({
  title,
  accessibilityLabel,
  icon,
  onPress,
  tone = 'default',
  busy = false,
}: {
  title: string;
  accessibilityLabel?: string;
  icon: IconName;
  onPress: () => void;
  tone?: 'default' | 'accent';
  busy?: boolean;
}) {
  const { colors } = useTheme();
  const accent = tone === 'accent';
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={accessibilityLabel ?? title}
      accessibilityState={{ busy, disabled: busy }}
      onPress={onPress}
      disabled={busy}
      hitSlop={8}
      className={`active:opacity-60 min-h-11 flex-row items-center gap-1.5 rounded-xl border px-3 ${accent ? 'border-accent' : 'border-border'}`}>
      {busy ? <ActivityIndicator size="small" color={colors.accent} /> : <Icon name={icon} size={18} color={colors.accent} />}
      <Text className={`font-mono-bold text-sm ${accent ? 'text-accent' : 'text-text'}`}>{title}</Text>
    </Pressable>
  );
}

/** One line of the details card: its label, the value (wrapping at large text), and an action or badge at the right. */
function Detail({ label, children, action }: { label: ReactNode; children: ReactNode; action?: ReactNode }) {
  return (
    <View className="flex-row flex-wrap items-center justify-between gap-x-3 gap-y-2 p-4">
      <View className="min-w-32 shrink grow gap-1">
        {label}
        {children}
      </View>
      {action}
    </View>
  );
}

/** A row of the actions card: an amber icon, the title in tracked capitals, and a chevron when it opens a screen. */
function ActionRow({ title, icon, onPress, chevron = false, busy = false }: { title: string; icon: IconName; onPress: () => void; chevron?: boolean; busy?: boolean }) {
  const { colors } = useTheme();
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={title}
      accessibilityState={{ busy, disabled: busy }}
      onPress={onPress}
      disabled={busy}
      className="active:opacity-60 min-h-14 flex-row items-center gap-3 px-4 py-3">
      {busy ? <ActivityIndicator testID="auth-button-busy" color={colors.accent} /> : <Icon name={icon} size={22} color={colors.accent} />}
      <Text className="flex-1 font-mono-bold text-sm tracking-[2px] text-text">{title.toUpperCase()}</Text>
      {chevron ? <Icon name="chevron-right" size={22} color={colors['text-muted']} /> : null}
    </Pressable>
  );
}
