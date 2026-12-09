import * as Clipboard from 'expo-clipboard';
import { useRouter } from 'expo-router';
import { Fragment, useEffect, useRef, useState, type ReactNode } from 'react';
import { ActivityIndicator, Pressable, Text, useWindowDimensions, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { FormScroll } from '@/components/ui/FormScroll';
import { Icon, type IconName } from '@/components/ui/Icon';
import { Backdrop, PAGE_LEFT_SHARE, PAGE_PORTRAIT_SIDE, PageTopBar, PageTopButton, PageTopDivider } from '@/components/ui/PageChrome';
import { isLandscape } from '@/features/map/layout';
import { initials } from '@/features/missions/format';
import { Avatar } from '@/features/missions/list/account-parts';
import { useCallsignDraft } from '@/features/profile/use-callsign-draft';
import { useScrolled } from '@/hooks/use-scrolled';
import { useRememberedObservable } from '@/hooks/use-observable';
import { api } from '@/lib/api/client';
import { failureMessage } from '@/lib/api/errors';
import { useCommandContext } from '@/lib/db/command-context-provider';
import { CALLSIGN_MAX } from '@/lib/identity/callsign';
import { useAccount } from '@/stores/account';
import { useMenu } from '@/stores/menu';
import { useProfile } from '@/stores/profile';
import { useTheme } from '@/theme/ThemeProvider';

import { callsignRefusal, saveCallsign } from './callsign-sync';
import { nameAndRank } from './name-and-rank';
import { currentPasses, observeMissionNames, passText } from './op-passes';
import { refreshMe } from './refresh-me';
import { request } from './request';
import { activeSubscription, subscriptionText } from './subscription';
import { AuthButton } from './ui/AuthButton';
import { AuthField } from './ui/AuthField';
import { CardButton, Label } from './ui/AccountParts';
import { AuthScreen, useNoKeyboardTrackingOnIOS } from './ui/AuthScreen';
import { FormError } from './ui/FormError';

/** How long Copy shows its check. */
const COPIED_MS = 2000;

/**
 * Account, in two sections. Profile: the avatar (its badge: the email to confirm, or the plan or pass) with the
 * callsign (edited in place), name and rank, the public ID with Copy, and a note on what these are for. Sign-in & plan:
 * the email (CONFIRMED, or a Confirm action), the plan (Free or the tier; opens Plans), any Op Passes in use or not used
 * yet, and Change password. Then Sign out and Delete account. Portrait stacks them; landscape puts Profile on the left
 * and the rest on the right. Opening it refreshes the user from the server; offline it shows the one stored on the
 * device. Nothing here touches the maps on this device.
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
      <AuthScreen topTitle="Account" eyebrow="Account" title="Account" subtitle="You're signed out." onBack={() => router.back()}>
        <AuthButton title="Sign in" variant="primary" onPress={signIn} />
      </AuthScreen>
    );
  }
  return <SignedIn user={user} />;
}

type User = NonNullable<ReturnType<typeof useAccount.getState>['user']>;

const SIGN_OUT_NOTE = 'Your maps stay on this device when you sign out.';
/** Under the profile: what the callsign, name and rank, and ID are for. */
export const PROFILE_NOTE =
  'Your default callsign and rank. Each mission can have its own, set on its Team screen. Teammates add you with your public ID or QR code.';
/** The keyboard keeps this much clear below a focused field (the callsign's Save row). */
const FIELD_CLEARANCE = 88;

function SignedIn({ user }: { user: User }) {
  useNoKeyboardTrackingOnIOS();
  const router = useRouter();
  const ctx = useCommandContext();
  const { colors } = useTheme();
  const { width, height } = useWindowDimensions();
  const insets = useSafeAreaInsets();
  const landscape = isLandscape(width, height);
  const leftScroll = useScrolled();
  const storedCallsign = useProfile((s) => s.callsign);
  // Held here, not in the card, so an edit survives the card moving sides when the device turns.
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

  /** Signed out on this device at once (the server is told best-effort), and back to the map. Maps and callsign stay. */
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

  const [now] = useState(Date.now);
  const sub = activeSubscription(user, now);
  const plan = subscriptionText(sub, now);
  // Op Passes in use (with when they expire) and not used yet; the missions they're on named as this device has them.
  const passes = currentPasses(user.op_passes, now);
  const passMissions = passes.flatMap((p) => (p.mission === null ? [] : [p.mission]));
  // null until read: the Op Passes row waits for the names rather than showing a pass without its mission, then with it.
  const missionNames = useRememberedObservable<ReadonlyMap<string, string> | null>(
    ctx.db,
    `pass-missions:${passMissions.join(',')}`,
    () => observeMissionNames(ctx.db, passMissions),
    null,
    [ctx, passMissions.join(',')],
  );
  const nameLine = nameAndRank(user);

  const callsignRow = editing ? (
    <View className="gap-3 px-4 py-3">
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
    <Row
      lead={<Avatar text={initials(storedCallsign ?? '')} user={user} size="landscape" ring="border-surface" />}
      action={<SquareButton icon="pencil-outline" label="Edit callsign" onPress={() => setEditing(true)} />}>
      <Label>Callsign</Label>
      {storedCallsign ? (
        <Text className="font-mono-bold text-2xl uppercase leading-[30px] tracking-[1.5px] text-text">{storedCallsign}</Text>
      ) : (
        <Text className="font-mono text-lg leading-[30px] text-text-muted">Not set</Text>
      )}
    </Row>
  );

  const profile = (
    <Section title="Profile">
      <Card testID="profile-card">
        {[
          <Fragment key="callsign">{callsignRow}</Fragment>,
          <Row key="name" action={<SquareButton icon="pencil-outline" label="Edit name and rank" onPress={() => router.push('/account/name')} />}>
            <Label>Name and rank</Label>
            {nameLine ? <Text className="text-lg font-semibold text-text">{nameLine}</Text> : <Text className="text-lg text-text-muted">Add your name and rank</Text>}
          </Row>,
          <Row
            key="id"
            action={<SquareButton icon={copied ? 'check' : 'content-copy'} label={copied ? 'Copied' : 'Copy public ID'} onPress={() => void copy()} />}>
            <Label>Public ID</Label>
            <Text className="font-mono-bold text-xl tracking-[2px] text-text">{user.public_id}</Text>
          </Row>,
          // While the callsign's refusal shows under the field, the note steps aside for it.
          ...(editing && callsign.invalid
            ? []
            : [
                <View key="note" testID="profile-note" className="flex-row gap-3 px-4 py-3">
                  {/* Half-way to the page's darker surface, so the note sits back from the rows above it. */}
                  <View pointerEvents="none" className="absolute inset-0 bg-surface-sunken opacity-50" />
                  <Icon name="information-outline" size={20} color={colors['text-muted']} />
                  <Text className="flex-1 text-base leading-6 text-text-muted">{PROFILE_NOTE}</Text>
                </View>,
              ]),
        ]}
      </Card>
    </Section>
  );

  const emailAction = user.email_confirmed ? (
    <View className="flex-row items-center gap-1.5 rounded-lg border border-success bg-success-subtle px-2.5 py-1">
      <Icon name="check" size={14} color={colors.success} />
      <Text className="font-mono-bold text-xs tracking-[2px] text-success">CONFIRMED</Text>
    </View>
  ) : (
    <CardButton title="Confirm" accessibilityLabel="Confirm email" icon="email-check-outline" tone="accent" busy={confirming} onPress={() => void confirm()} />
  );

  const signInAndPlan = (
    <Section title="Sign-in & plan">
      <Card testID="account-details">
        {[
          <Row key="email" lead={<LeadIcon name="email-outline" />} action={emailAction}>
            <Label>Email</Label>
            <Text className="text-lg font-semibold text-text">{user.email}</Text>
            {user.email_confirmed ? null : <Text className="text-sm text-text-muted">Not confirmed yet.</Text>}
            <FormError message={confirmError} />
          </Row>,
          <Pressable
            key="plan"
            testID="account-plan"
            accessibilityRole="button"
            accessibilityLabel={`Plan: ${plan.title}${plan.detail ? `. ${plan.detail}` : ''}. See plans`}
            onPress={() => router.push('/plans')}
            className="active:opacity-60">
            <Row
              lead={<LeadIcon name={sub ? 'star' : 'star-outline'} accent />}
              action={
                <View className="flex-row items-center gap-1">
                  <Text className="text-lg font-bold text-accent">See plans</Text>
                  <Icon name="chevron-right" size={22} color={colors.accent} />
                </View>
              }>
              <Label>Plan</Label>
              <Text className="text-lg font-semibold text-text">{plan.title}</Text>
              {plan.detail ? <Text className="text-sm text-text-muted">{plan.detail}</Text> : null}
            </Row>
          </Pressable>,
          ...(passes.length > 0 && missionNames !== null
            ? [
                <Row key="passes" lead={<LeadIcon name="ticket-outline" accent />}>
                  <Label>Op Passes</Label>
                  <View testID="account-passes" className="gap-3">
                    {passes.map((pass) => {
                      const text = passText(pass, pass.mission === null ? null : (missionNames.get(pass.mission) ?? null));
                      return (
                        <View key={pass.id} accessible accessibilityLabel={`${text.title}. ${text.detail}`} className="gap-0.5">
                          <Text className="text-lg font-semibold text-text">{text.title}</Text>
                          <Text className="text-sm text-text-muted">{text.detail}</Text>
                        </View>
                      );
                    })}
                  </View>
                </Row>,
              ]
            : []),
          <Pressable
            key="password"
            accessibilityRole="button"
            accessibilityLabel="Change password"
            onPress={() => router.push('/account/change-password')}
            className="active:opacity-60">
            <Row lead={<LeadIcon name="lock-outline" />} action={<Icon name="chevron-right" size={22} color={colors['text-muted']} />}>
              <Text className="text-lg font-bold text-text">Change password</Text>
            </Row>
          </Pressable>,
        ]}
      </Card>
    </Section>
  );

  const leave = (
    <View testID="account-actions" className="items-center gap-4">
      <Pressable
        accessibilityRole="button"
        accessibilityLabel="Sign out"
        accessibilityState={{ busy: signingOut, disabled: signingOut }}
        disabled={signingOut}
        onPress={() => void signOut()}
        className="active:opacity-60 min-h-14 w-full flex-row items-center justify-center gap-3 rounded-2xl border border-border bg-surface px-4">
        {signingOut ? <ActivityIndicator testID="auth-button-busy" color={colors.text} /> : <Icon name="logout" size={22} color={colors.text} />}
        <Text className="text-lg font-bold text-text">Sign out</Text>
      </Pressable>
      <Text className="text-center text-base text-text-muted">{SIGN_OUT_NOTE}</Text>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel="Delete account"
        onPress={() => router.push('/account/delete')}
        hitSlop={8}
        className="active:opacity-60 min-h-12 flex-row items-center justify-center gap-2 px-4">
        <Icon name="trash-can-outline" size={20} color={colors.danger} />
        <Text className="text-lg font-bold text-danger">Delete account</Text>
      </Pressable>
    </View>
  );

  // Your QR code opens in its sheet, from the top right, as the mission code does on Team.
  const codeButton = <PageTopButton icon="qrcode" label="Show my code" onPress={() => router.push('/account/code')} />;

  if (landscape) {
    // Profile under the top bar on the left; Sign-in & plan on the right, its section title level with Profile's.
    const leftWidth = Math.round(width * PAGE_LEFT_SHARE);
    const top = insets.top + 12;
    return (
      <View testID="account-landscape" className="flex-1 flex-row overflow-hidden bg-surface-sunken">
        <Backdrop width={width} height={height} />
        <View testID="account-left" style={{ width: leftWidth }}>
          <PageTopBar
            testID="auth-top"
            title="Account"
            onBack={() => router.back()}
            right={codeButton}
            style={{ paddingTop: top, paddingLeft: insets.left + 24, paddingRight: 12 }}
          />
          <PageTopDivider testID="auth-top-divider" scrolled={leftScroll.scrolled} />
          <FormScroll
            testID="account-left-scroll"
            bottomOffset={FIELD_CLEARANCE}
            keyboardShouldPersistTaps="handled"
            onScroll={leftScroll.onScroll}
            scrollEventThrottle={leftScroll.scrollEventThrottle}
            contentContainerStyle={{ paddingTop: 16, paddingBottom: insets.bottom + 24, paddingLeft: insets.left + 24, paddingRight: 12 }}
            showsVerticalScrollIndicator={false}>
            {profile}
          </FormScroll>
        </View>
        <FormScroll
          testID="account-right-scroll"
          bottomOffset={FIELD_CLEARANCE}
          keyboardShouldPersistTaps="handled"
          contentContainerStyle={{ paddingTop: top + 44 + 1 + 16, paddingBottom: insets.bottom + 24, paddingLeft: 12, paddingRight: insets.right + 24 }}
          showsVerticalScrollIndicator={false}>
          <View className="gap-6">
            {signInAndPlan}
            {leave}
          </View>
        </FormScroll>
      </View>
    );
  }

  return (
    <View testID="account-portrait" className="flex-1 overflow-hidden bg-surface-sunken">
      <Backdrop width={width} height={height} />
      <PageTopBar testID="auth-top" title="Account" onBack={() => router.back()} right={codeButton} />
      <PageTopDivider testID="auth-top-divider" scrolled={leftScroll.scrolled} />
      <FormScroll
        testID="auth-scroll"
        bottomOffset={FIELD_CLEARANCE}
        keyboardShouldPersistTaps="handled"
        onScroll={leftScroll.onScroll}
        scrollEventThrottle={leftScroll.scrollEventThrottle}
        contentContainerStyle={{
          flexGrow: 1,
          paddingTop: 16,
          paddingBottom: insets.bottom + 24,
          paddingLeft: insets.left + PAGE_PORTRAIT_SIDE,
          paddingRight: insets.right + PAGE_PORTRAIT_SIDE,
        }}
        showsVerticalScrollIndicator={false}>
        <View className="gap-8">
          {profile}
          {signInAndPlan}
        </View>
        {/* Sign out and Delete sit low, apart from the details, as the design has them. */}
        <View className="min-h-10 flex-1" />
        {leave}
      </FormScroll>
    </View>
  );
}

/** A section: its title in small tracked capitals over its card. */
function Section({ title, children }: { title: string; children: ReactNode }) {
  return (
    <View className="gap-3">
      <Text accessibilityRole="header" className="font-mono-bold text-sm uppercase tracking-[4px] text-text-muted">
        {title}
      </Text>
      {children}
    </View>
  );
}

/** A card of rows with a line between each: the faint outline and lines of Team's cards. */
function Card({ testID, children }: { testID: string; children: ReactNode[] }) {
  return (
    <View testID={testID} className="overflow-hidden rounded-2xl border border-border-subtle bg-surface">
      {children.map((row, i) => (
        <Fragment key={i}>
          {i > 0 ? <View className="h-px bg-border-subtle" /> : null}
          {row}
        </Fragment>
      ))}
    </View>
  );
}

/** One row: what leads it (an icon, the avatar), its label and value (wrapping at large text), and an action at the right. */
function Row({ lead, action, children }: { lead?: ReactNode; action?: ReactNode; children: ReactNode }) {
  return (
    <View className="min-h-[52px] flex-row items-center gap-4 px-4 py-2.5">
      {lead}
      <View className="min-w-0 shrink grow gap-0.5">{children}</View>
      {action}
    </View>
  );
}

/** A row's leading icon: muted, or amber for the plan and passes. */
function LeadIcon({ name, accent = false }: { name: IconName; accent?: boolean }) {
  const { colors } = useTheme();
  return <Icon name={name} size={24} color={accent ? colors.accent : colors['text-muted']} />;
}

/** The profile rows' square outlined icon button (Edit, Copy). */
function SquareButton({ icon, label, onPress }: { icon: IconName; label: string; onPress: () => void }) {
  const { colors } = useTheme();
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      onPress={onPress}
      // 40 points with the slop past 44, as the mockup's buttons are a little smaller than the rows.
      hitSlop={6}
      className="active:opacity-60 h-10 w-10 items-center justify-center rounded-xl border border-border bg-surface-sunken">
      <Icon name={icon} size={20} color={colors.text} />
    </Pressable>
  );
}
