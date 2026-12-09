import { useIsFocused, useRouter } from 'expo-router';
import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react';
import { ActivityIndicator, Linking, Platform, Pressable, Text, View } from 'react-native';

import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { MenuSegmented } from '@/components/menu/MenuSegmented';
import { Icon, type IconName } from '@/components/ui/Icon';
import { Toast } from '@/components/ui/Toast';
import { PRIVACY_URL, TERMS_URL } from '@/features/account/links';
import { activeSubscription, PLAN_NAMES, type Plan } from '@/features/account/subscription';
import { Label } from '@/features/account/ui/AccountParts';
import { AuthButton } from '@/features/account/ui/AuthButton';
import { AuthScreen, useAuthLandscape } from '@/features/account/ui/AuthScreen';
import { useMissionIntent } from '@/features/sharing/mission-intent';
import { useAccount } from '@/stores/account';
import { useToast } from '@/stores/toast';
import { useTheme } from '@/theme/ThemeProvider';

import { PLANS, TIER_SEATS, type Period } from './catalog';
import {
  BOUGHT_PASS,
  BOUGHT_PLAN,
  CONFIRM_EMAIL_FIRST,
  coversLine,
  CURRENT_PLAN,
  LOAD_FAILED,
  NONE_OFFERED,
  NOTHING_TO_RESTORE,
  PASS_HINT,
  PASS_HOURS,
  planPill,
  PLANS_SUBTITLE,
  PLANS_SUBTITLE_TO_START,
  PLANS_TITLE,
  PENDING,
  purchaseFailed,
  RESTORED,
  termsNote,
  tierLabel,
  unconfirmed,
  UNAVAILABLE,
  unusedPassesLine,
} from './messages';
import { buy, loadOffers, purchasesAvailable, refreshAccess, restore, type Bought, type Offers, type StoreOffer } from './purchases';

type User = NonNullable<ReturnType<typeof useAccount.getState>['user']>;
type Kind = 'subscription' | 'op_pass';

const open = (url: string) => void Linking.openURL(url).catch(() => {});

const KINDS = [
  { value: 'subscription' as const, label: 'Subscription', leadingIcon: 'star-outline' as const },
  { value: 'op_pass' as const, label: 'Op Pass', leadingIcon: 'ticket-outline' as const },
];
const PERIODS = [
  { value: 'monthly' as const, label: 'Monthly' },
  { value: 'annual' as const, label: 'Annual' },
];
/** After a subscription's price on its row and the button ("$3.99/mo"), and read out in full. */
const PER: Record<Period, { short: string; spoken: string }> = { monthly: { short: '/mo', spoken: ' a month' }, annual: { short: '/yr', spoken: ' a year' } };

/** The account's unused Op Passes (bought, not yet bound to a mission). */
const unusedPasses = (user: User) => user.op_passes.filter((p) => p.mission === null && p.expires_at === null).length;

/**
 * Plans (from Account, or from Team when a host has nothing to start with), in the account screens' frame: a
 * Subscription / Op Pass switch, the tiers as a pick-one list with the store's prices (monthly or annual), and one buy
 * button for the tier picked, with the store's terms, Restore purchases, Terms and Privacy under it. The pill at the top
 * shows the plan in use. Buying goes through the store, then the server confirms it and the account updates: access only
 * ever comes from the server.
 */
export function PlansScreen({ startMissionId = null }: { startMissionId?: string | null } = {}) {
  const router = useRouter();
  const user = useAccount((s) => s.user);
  if (!user) {
    const signIn = () => router.replace('/account/sign-in?from=menu');
    return (
      <AuthScreen modal topTitle="Plans" eyebrow="Plans" title="Plans" subtitle="Sign in to buy a plan or an Op Pass." onBack={() => router.back()}>
        <AuthButton title="Sign in" variant="primary" onPress={signIn} />
      </AuthScreen>
    );
  }
  return <SignedIn user={user} startMissionId={startMissionId} />;
}

type Loaded = { state: 'loading' } | { state: 'ready'; offers: Offers } | { state: 'failed' } | { state: 'unavailable' };

/** One row of the list: a tier, its offer (null when the store doesn't have it) and whether it's the plan in use. */
type Choice = { plan: Plan; offer: StoreOffer | null; current: boolean };

function SignedIn({ user, startMissionId }: { user: User; startMissionId: string | null }) {
  const router = useRouter();
  const landscape = useAuthLandscape();
  const available = purchasesAvailable();
  const [loaded, setLoaded] = useState<Loaded>(available ? { state: 'loading' } : { state: 'unavailable' });
  const [kind, setKind] = useState<Kind>('subscription');
  // Opens on the period of the plan in use, so its tier reads CURRENT straight away.
  const [period, setPeriod] = useState<Period>(() => activeSubscription(user, Date.now())?.period ?? 'monthly');
  // The tier picked on each list; until one is, the list's own default (see below).
  const [picked, setPicked] = useState<Record<Kind, Plan | null>>({ subscription: null, op_pass: null });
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
        // Opened to start sharing a mission: back to where Start sharing was tapped, which starts it (Start with…
        // first when a pass could cover it). Otherwise Plans stays open: the toast shows here, and the pill and CURRENT
        // move to what was just bought.
        if (startMissionId) {
          useMissionIntent.getState().ask(startMissionId, 'start');
          router.back();
          return;
        }
        useToast.getState().show(offer.sold.kind === 'op_pass' ? BOUGHT_PASS(offer.sold.plan) : BOUGHT_PLAN(offer.sold.plan), 'info');
      },
    );

  const restorePurchases = () =>
    void run(
      'restore',
      () => restore(user.public_id),
      () => {
        const after = useAccount.getState().user;
        const has = after !== null && (activeSubscription(after, Date.now()) !== null || unusedPasses(after) > 0);
        useToast.getState().show(has ? RESTORED : NOTHING_TO_RESTORE, 'info');
      },
    );

  const sub = activeSubscription(user, now);
  const current = sub?.plan ?? null;
  // A store plan is current only on its own period (Squad monthly isn't Squad annual); a free grant has none, so it is on both.
  const isCurrent = (plan: Plan) => plan === current && (sub?.period == null || sub.period === period);
  const offers = loaded.state === 'ready' && hasOffers(loaded.offers) ? loaded.offers : null;

  // The rows: every tier for a subscription (one the store doesn't offer says so, and can't be picked); the passes on offer.
  const choices: Choice[] = !offers
    ? []
    : kind === 'subscription'
      ? PLANS.map((plan) => ({ plan, offer: offers.subscriptions[plan]?.[period] ?? null, current: isCurrent(plan) }))
      : offers.passes.map((offer) => ({ plan: offer.sold.plan, offer, current: false }));
  // What was picked, else the plan in use, else the first on offer.
  const chosen =
    choices.find((c) => c.plan === picked[kind] && c.offer) ?? choices.find((c) => c.current && c.offer) ?? choices.find((c) => c.offer) ?? null;
  const pick = (plan: Plan) => setPicked((prev) => ({ ...prev, [kind]: plan }));

  const kindSwitch = <MenuSegmented options={KINDS} value={kind} onChange={setKind} />;

  const heading =
    kind === 'subscription' ? (
      <View className="flex-row flex-wrap items-center justify-between gap-3">
        <Label>{coversLine(period)}</Label>
        <View className="w-48">
          <MenuSegmented options={PERIODS} value={period} onChange={setPeriod} />
        </View>
      </View>
    ) : (
      <PassCard unused={unusedPasses(user)} />
    );

  let list: ReactNode;
  if (offers) {
    list = (
      <View testID="plans-list" accessibilityRole="radiogroup" className="gap-3">
        {choices.map((choice) => (
          <ChoiceRow
            key={choice.plan}
            choice={choice}
            per={kind === 'subscription' ? PER[period] : null}
            selected={chosen?.plan === choice.plan}
            onPick={() => pick(choice.plan)}
          />
        ))}
      </View>
    );
  } else if (loaded.state === 'loading') {
    list = <Spinner />;
  } else {
    const message = loaded.state === 'unavailable' ? UNAVAILABLE : loaded.state === 'failed' ? LOAD_FAILED : NONE_OFFERED;
    list = (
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

  const buyButton = chosen?.offer ? (
    <BuyButton offer={chosen.offer} current={chosen.current} switching={current !== null} period={period} busy={busy} onBuy={purchase} />
  ) : null;

  const terms = (
    <Terms
      note={offers ? termsNote(kind, period, Platform.OS) : null}
      centred={!landscape}
      restore={available ? { busy: busy === 'restore', onPress: restorePurchases } : null}
    />
  );

  const toast = <PlansToast landscape={landscape} />;
  if (landscape) {
    return (
      <View className="flex-1">
        <AuthScreen
          modal
          compact
          topTitle="Plans"
          eyebrow="Plans"
          title={PLANS_TITLE}
          mark={false}
          onBack={() => router.back()}
          topRight={<PlanPill plan={current} />}
          aside={
            <View className="gap-6">
              <Text className="font-mono text-base leading-6 text-text-muted">{startMissionId ? PLANS_SUBTITLE_TO_START : PLANS_SUBTITLE}</Text>
              {kindSwitch}
              {terms}
            </View>
          }>
          {offers ? heading : null}
          {list}
          {buyButton}
        </AuthScreen>
        {toast}
      </View>
    );
  }
  return (
    <View className="flex-1">
      <AuthScreen
        modal
        compact
        topTitle="Plans"
        eyebrow="Plans"
        title={PLANS_TITLE}
        subtitle={startMissionId ? PLANS_SUBTITLE_TO_START : PLANS_SUBTITLE}
        onBack={() => router.back()}
        topRight={<PlanPill plan={current} />}
        footer={
          <View className="w-full gap-4">
            {buyButton}
            {terms}
          </View>
        }>
        {kindSwitch}
        {offers ? heading : null}
        {list}
      </AuthScreen>
      {toast}
    </View>
  );
}

/**
 * Plans' own toasts (bought, restored, a failure), shown over it while it is the screen on top, as Team does: under the
 * iOS card the top inset is the card's, not the screen's.
 */
function PlansToast({ landscape }: { landscape: boolean }) {
  const focused = useIsFocused();
  const insets = useSafeAreaInsets();
  return focused ? <Toast top={(Platform.OS === 'ios' && !landscape ? 0 : insets.top) + 8} landscape={landscape} /> : null;
}

const hasOffers = (offers: Offers) => offers.passes.length > 0 || Object.keys(offers.subscriptions).length > 0;

/** Top right: the plan in use, as an outlined pill (a filled green dot when there is one). */
function PlanPill({ plan }: { plan: Plan | null }) {
  const text = planPill(plan);
  return (
    <View testID="plans-pill" accessible accessibilityLabel={text} className="min-h-9 flex-row items-center gap-2 rounded-full border border-border px-3.5">
      <View className={`h-2 w-2 rounded-full border ${plan ? 'border-success bg-success' : 'border-text-muted'}`} />
      <Text className={`font-mono-bold text-xs tracking-[2px] ${plan ? 'text-success' : 'text-text-muted'}`}>{text.toUpperCase()}</Text>
    </View>
  );
}

/** Over the Op Passes: how long one lasts and when it starts, and any the account already has. */
function PassCard({ unused }: { unused: number }) {
  const { colors } = useTheme();
  return (
    <View testID="plans-pass-card" className="flex-row items-start gap-3 rounded-2xl border border-border bg-surface p-4">
      <Icon name="clock-outline" size={22} color={colors.accent} />
      <View className="flex-1 gap-1">
        <Text className="font-mono text-sm leading-5 text-text-body">
          <Text className="font-mono-bold text-text">{PASS_HOURS}</Text>
          {PASS_HINT}
        </Text>
        {unused > 0 ? <Text className="font-mono text-sm leading-5 text-text-muted">{unusedPassesLine(unused)}</Text> : null}
      </View>
    </View>
  );
}

/** One tier, picked with a radio: its name, players and price, on a card a step lighter than the page; the plan in use is marked CURRENT. */
function ChoiceRow({ choice, per, selected, onPick }: { choice: Choice; per: (typeof PER)[Period] | null; selected: boolean; onPick: () => void }) {
  const { colors } = useTheme();
  const { plan, offer, current } = choice;
  const off = offer === null;
  return (
    <Pressable
      accessibilityRole="radio"
      accessibilityLabel={tierLabel(plan, offer?.price ?? null, per?.spoken ?? '')}
      accessibilityState={{ checked: selected, disabled: off }}
      disabled={off}
      onPress={onPick}
      className={`active:opacity-60 min-h-20 flex-row items-center gap-4 rounded-2xl border px-4 py-3 ${
        selected ? 'border-accent bg-accent-selected' : 'border-border bg-surface'
      } ${off ? 'opacity-40' : ''}`}>
      <Radio on={selected} />
      <View className="flex-1 gap-1">
        <View className="flex-row flex-wrap items-center gap-2">
          <Text className="font-mono-bold text-sm tracking-[3px] text-text">{PLAN_NAMES[plan].toUpperCase()}</Text>
          {current ? (
            <View className="rounded-md border border-success px-1.5 py-0.5">
              <Text className="font-mono-bold text-[10px] tracking-[2px] text-success">CURRENT</Text>
            </View>
          ) : null}
        </View>
        <View className="flex-row items-center gap-1.5">
          <Icon name="account-multiple-outline" size={16} color={colors['text-muted']} />
          <Text className="shrink font-mono text-sm text-text-muted">
            {'Up to '}
            <Text className="font-mono-bold text-text">{TIER_SEATS[plan]}</Text>
            {' members'}
          </Text>
        </View>
      </View>
      {offer ? (
        <Text className="font-mono-bold text-xl text-text">
          {offer.price}
          {per ? <Text className="font-mono text-xs text-text-muted">{` ${per.short}`}</Text> : null}
        </Text>
      ) : (
        <Text className="font-mono text-sm text-text-muted">Not on offer</Text>
      )}
    </Pressable>
  );
}

/** The list's radio: an empty ring, or amber with a dark centre when picked. */
function Radio({ on }: { on: boolean }) {
  return (
    <View className={`h-6 w-6 items-center justify-center rounded-full border-2 ${on ? 'border-accent bg-accent' : 'border-text-muted'}`}>
      {on ? <View className="h-2.5 w-2.5 rounded-full bg-on-accent" /> : null}
    </View>
  );
}

/**
 * Buys the tier picked: Subscribe (Switch from another plan) or Buy, the tier and price being on the card picked above
 * it (and read out with the button); on the plan in use it says so, and does nothing.
 */
function BuyButton({
  offer,
  current,
  switching,
  period,
  busy,
  onBuy,
}: {
  offer: StoreOffer;
  current: boolean;
  switching: boolean;
  period: Period;
  busy: string | null;
  onBuy: (offer: StoreOffer) => void;
}) {
  const name = PLAN_NAMES[offer.sold.plan];
  let title: string;
  let label: string;
  let icon: IconName;
  if (offer.sold.kind === 'op_pass') {
    title = 'Buy';
    label = `Buy ${name} pass, ${offer.price}`;
    icon = 'ticket-outline';
  } else {
    title = current ? CURRENT_PLAN : switching ? 'Switch' : 'Subscribe';
    label = current ? CURRENT_PLAN : `${title} to ${name}, ${offer.price}${PER[period].spoken}`;
    icon = 'star-outline';
  }
  return (
    <View testID="plans-buy">
      <AuthButton
        title={title}
        accessibilityLabel={label}
        variant="primary"
        icon={icon}
        disabled={current}
        busy={busy === offer.pkg.product.identifier}
        onPress={() => onBuy(offer)}
      />
    </View>
  );
}

/** Under the button: the store's terms for what is picked, then Restore purchases · Terms · Privacy. */
function Terms({ note, centred, restore }: { note: string | null; centred: boolean; restore: { busy: boolean; onPress: () => void } | null }) {
  const align = centred ? 'text-center' : '';
  const link = (title: string, onPress: () => void, busy = false) => (
    <Text
      accessibilityRole="link"
      accessibilityLabel={title}
      accessibilityState={{ busy, disabled: busy }}
      onPress={busy ? undefined : onPress}
      className={`font-mono-bold text-accent ${busy ? 'opacity-40' : ''}`}>
      {title}
    </Text>
  );
  return (
    <View testID="plans-terms" className="gap-1.5">
      {note ? <Text className={`font-mono text-xs leading-5 text-text-muted ${align}`}>{note}</Text> : null}
      <Text className={`font-mono text-xs leading-5 text-text-muted ${align}`}>
        {restore ? (
          <>
            {link('Restore purchases', restore.onPress, restore.busy)}
            {' · '}
          </>
        ) : null}
        {link('Terms', () => open(TERMS_URL))}
        {' · '}
        {link('Privacy', () => open(PRIVACY_URL))}
      </Text>
    </View>
  );
}

function Spinner() {
  const { colors } = useTheme();
  return <ActivityIndicator testID="plans-loading" color={colors['text-muted']} />;
}
