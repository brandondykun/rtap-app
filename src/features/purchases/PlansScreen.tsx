import { useRouter } from 'expo-router';
import { Fragment, useCallback, useEffect, useRef, useState, type ReactNode } from 'react';
import { ActivityIndicator, Linking, Platform, Text, View } from 'react-native';

import { MenuSegmented } from '@/components/menu/MenuSegmented';
import { PRIVACY_URL, TERMS_URL } from '@/features/account/links';
import { activeSubscription, PLAN_NAMES, subscriptionText } from '@/features/account/subscription';
import { ActionRow, CardButton, Detail, Label } from '@/features/account/ui/AccountParts';
import { AuthButton } from '@/features/account/ui/AuthButton';
import { AuthScreen } from '@/features/account/ui/AuthScreen';
import { useAccount } from '@/stores/account';
import { useToast } from '@/stores/toast';
import { useTheme } from '@/theme/ThemeProvider';

import { PLANS, type Period } from './catalog';
import {
  BOUGHT_PASS,
  BOUGHT_PLAN,
  CONFIRM_EMAIL_FIRST,
  LOAD_FAILED,
  NONE_OFFERED,
  NOTHING_TO_RESTORE,
  passName,
  PASSES_HINT,
  PENDING,
  PLANS_SUBTITLE,
  playersLine,
  purchaseFailed,
  RENEWAL_NOTE_ANDROID,
  RENEWAL_NOTE_IOS,
  RESTORED,
  unconfirmed,
  UNAVAILABLE,
  unusedPassesLine,
} from './messages';
import { buy, loadOffers, purchasesAvailable, refreshAccess, restore, type Bought, type Offers, type StoreOffer } from './purchases';

type User = NonNullable<ReturnType<typeof useAccount.getState>['user']>;

const open = (url: string) => void Linking.openURL(url).catch(() => {});

const PERIODS = [
  { value: 'monthly' as const, label: 'Monthly' },
  { value: 'annual' as const, label: 'Annual' },
];
const PER: Record<Period, string> = { monthly: 'month', annual: 'year' };

/** The account's unused Op Passes (bought, not yet bound to a mission). */
const unusedPasses = (user: User) => user.op_passes.filter((p) => p.mission === null && p.expires_at === null).length;

/**
 * Plans (from Account, or from Team when a host has nothing to start with): the four tiers, monthly or annual, and Op
 * Passes, with the store's prices; Restore purchases; the renewal terms. Buying goes through the store, then the server
 * confirms it and the account updates: access only ever comes from the server.
 */
export function PlansScreen() {
  const router = useRouter();
  const user = useAccount((s) => s.user);
  if (!user) {
    const signIn = () => router.replace('/account/sign-in?from=menu');
    return (
      <AuthScreen modal eyebrow="Account" title="Plans" subtitle="Sign in to buy a plan or an Op Pass." onBack={() => router.back()}>
        <AuthButton title="Sign in" variant="primary" onPress={signIn} />
      </AuthScreen>
    );
  }
  return <SignedIn user={user} />;
}

type Loaded = { state: 'loading' } | { state: 'ready'; offers: Offers } | { state: 'failed' } | { state: 'unavailable' };

function SignedIn({ user }: { user: User }) {
  const router = useRouter();
  const { colors } = useTheme();
  const available = purchasesAvailable();
  const [loaded, setLoaded] = useState<Loaded>(available ? { state: 'loading' } : { state: 'unavailable' });
  const [period, setPeriod] = useState<Period>('monthly');
  // What is being bought (a product id) or restored; a ref too, so a second tap in the same frame sees the first.
  const [busy, setBusy] = useState<string | null>(null);
  const busyRef = useRef(false);
  // When the screen opened: whether a plan is still running is read against it, as Account does.
  const [now] = useState(Date.now);

  // Starts from `loading` (the first state, or Try again's); the answer lands when the store replies.
  const load = useCallback(() => {
    loadOffers(user.public_id).then(
      (offers) => setLoaded({ state: 'ready', offers }),
      (error: unknown) => {
        console.warn('[purchases] offers', error);
        setLoaded({ state: 'failed' });
      },
    );
  }, [user.public_id]);

  useEffect(() => {
    if (!available) return;
    load();
    // Opening Plans also catches up on anything bought that the server hasn't heard of yet.
    void refreshAccess();
  }, [available, load]);

  const run = async (what: string, send: () => Promise<Bought>, done: () => void) => {
    if (busyRef.current) return;
    if (!user.email_confirmed) {
      useToast.getState().show(CONFIRM_EMAIL_FIRST);
      return;
    }
    busyRef.current = true;
    setBusy(what);
    const result = await send();
    busyRef.current = false;
    setBusy(null);
    const toast = useToast.getState();
    switch (result.kind) {
      case 'done':
        done();
        break;
      case 'unconfirmed': {
        const { message, detail } = unconfirmed(result.failure);
        toast.show(message, 'error', { detail });
        break;
      }
      case 'pending':
        toast.show(PENDING, 'info');
        break;
      case 'failed': {
        const { message, detail } = purchaseFailed(result.message);
        toast.show(message, 'error', { detail });
        break;
      }
      case 'cancelled':
        break;
    }
  };

  const purchase = (offer: StoreOffer) =>
    void run(
      offer.pkg.product.identifier,
      () => buy(user.public_id, offer.pkg),
      () => {
        useToast.getState().show(offer.sold.kind === 'op_pass' ? BOUGHT_PASS(offer.sold.plan) : BOUGHT_PLAN(offer.sold.plan), 'info');
        router.back();
      },
    );

  const restorePurchases = () =>
    void run(
      'restore',
      () => restore(user.public_id),
      () => {
        const now = Date.now();
        const after = useAccount.getState().user;
        const has = after !== null && (activeSubscription(after, now) !== null || unusedPasses(after) > 0);
        useToast.getState().show(has ? RESTORED : NOTHING_TO_RESTORE, 'info');
      },
    );

  const current = activeSubscription(user, now);
  const currentText = subscriptionText(current, now);
  const unused = unusedPasses(user);

  const status = (
    <Card testID="plans-current">
      <Detail label={<Label>Your plan</Label>}>
        <Text className="font-mono text-base text-text">{currentText.title}</Text>
        {currentText.detail ? <Text className="font-mono text-sm text-text-muted">{currentText.detail}</Text> : null}
        {unused > 0 ? <Text className="font-mono text-sm text-text-muted">{unusedPassesLine(unused)}</Text> : null}
      </Detail>
    </Card>
  );

  let offers: ReactNode;
  if (loaded.state === 'ready' && hasOffers(loaded.offers)) {
    const { subscriptions, passes } = loaded.offers;
    offers = (
      <>
        <MenuSegmented options={PERIODS} value={period} onChange={setPeriod} />
        <Card testID="plans-tiers">
          {PLANS.map((plan) => {
            const offer = subscriptions[plan]?.[period];
            const isCurrent = current?.plan === plan;
            return (
              <Detail
                key={plan}
                label={<Label>{PLAN_NAMES[plan]}</Label>}
                action={
                  isCurrent ? (
                    <Badge text="CURRENT" />
                  ) : offer ? (
                    <CardButton
                      title={current ? 'Switch' : 'Subscribe'}
                      accessibilityLabel={`${current ? 'Switch to' : 'Subscribe to'} ${PLAN_NAMES[plan]}`}
                      icon="star-outline"
                      tone="accent"
                      busy={busy === offer.pkg.product.identifier}
                      onPress={() => purchase(offer)}
                    />
                  ) : null
                }>
                <Text className="font-mono text-base text-text">{offer ? `${offer.price} / ${PER[period]}` : 'Not on offer'}</Text>
                <Text className="font-mono text-sm text-text-muted">{playersLine(plan)}</Text>
              </Detail>
            );
          })}
        </Card>
        {passes.length > 0 ? (
          <View className="gap-2">
            <Text className="font-mono text-sm text-text-muted">{PASSES_HINT}</Text>
            <Card testID="plans-passes">
              {passes.map((offer) => (
                <PassRow key={offer.pkg.product.identifier} offer={offer} busy={busy === offer.pkg.product.identifier} onBuy={() => purchase(offer)} />
              ))}
            </Card>
          </View>
        ) : null}
      </>
    );
  } else if (loaded.state === 'loading') {
    offers = <ActivityIndicator testID="plans-loading" color={colors['text-muted']} />;
  } else {
    const message = loaded.state === 'unavailable' ? UNAVAILABLE : loaded.state === 'failed' ? LOAD_FAILED : NONE_OFFERED;
    offers = (
      <View className="gap-3">
        <Text testID="plans-message" className="font-mono text-base text-text-muted">
          {message}
        </Text>
        {loaded.state === 'failed' ? (
          <AuthButton
            title="Try again"
            variant="secondary"
            onPress={() => {
              setLoaded({ state: 'loading' });
              load();
            }}
          />
        ) : null}
      </View>
    );
  }

  return (
    <AuthScreen modal eyebrow="Account" title="Plans" subtitle={PLANS_SUBTITLE} onBack={() => router.back()}>
      <View className="gap-3">
        {status}
        {offers}
        {available ? (
          <Card testID="plans-actions">
            <ActionRow title="Restore purchases" icon="restore" busy={busy === 'restore'} onPress={restorePurchases} />
          </Card>
        ) : null}
        <Text className="font-mono text-xs leading-5 text-text-muted">
          {Platform.OS === 'android' ? RENEWAL_NOTE_ANDROID : RENEWAL_NOTE_IOS}{' '}
          <Text accessibilityRole="link" accessibilityLabel="Terms" onPress={() => open(TERMS_URL)} className="text-accent">
            Terms
          </Text>
          {' · '}
          <Text accessibilityRole="link" accessibilityLabel="Privacy Policy" onPress={() => open(PRIVACY_URL)} className="text-accent">
            Privacy Policy
          </Text>
        </Text>
      </View>
    </AuthScreen>
  );
}

const hasOffers = (offers: Offers) => offers.passes.length > 0 || Object.keys(offers.subscriptions).length > 0;

function PassRow({ offer, busy, onBuy }: { offer: StoreOffer; busy: boolean; onBuy: () => void }) {
  return (
    <Detail
      label={<Label>{passName(offer.sold.plan)}</Label>}
      action={<CardButton title="Buy" accessibilityLabel={`Buy ${passName(offer.sold.plan)}`} icon="ticket-outline" tone="accent" busy={busy} onPress={onBuy} />}>
      <Text className="font-mono text-base text-text">{offer.price}</Text>
      <Text className="font-mono text-sm text-text-muted">{playersLine(offer.sold.plan)}</Text>
    </Detail>
  );
}

/** The Account screen's card: rows with hairlines between them. */
function Card({ testID, children }: { testID: string; children: ReactNode }) {
  const rows = Array.isArray(children) ? children : [children];
  return (
    <View testID={testID} className="overflow-hidden rounded-2xl border border-border bg-surface-sunken">
      {rows.map((row, i) => (
        <Fragment key={i}>
          {i > 0 ? <View className="h-px bg-border" /> : null}
          {row}
        </Fragment>
      ))}
    </View>
  );
}

/** A small outlined capitals badge (the current tier), like Account's CONFIRMED. */
function Badge({ text }: { text: string }) {
  return (
    <View className="rounded-lg border border-success px-2.5 py-1">
      <Text className="font-mono-bold text-xs tracking-[2px] text-success">{text}</Text>
    </View>
  );
}
