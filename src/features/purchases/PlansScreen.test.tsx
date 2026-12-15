import { act, fireEvent, screen, waitFor, within } from '@testing-library/react-native';
import Purchases from 'react-native-purchases';

import type { components } from '@/lib/api/schema';
import { saveTokens } from '@/lib/api/tokens';
import { DEFAULT_ACCOUNT, useAccount } from '@/stores/account';
import { useToast } from '@/stores/toast';
import { renderWithProviders } from '@/test-utils/render';

import { CONFIRM_EMAIL_FIRST, CURRENT_PLAN, LOAD_FAILED, NOTHING_TO_RESTORE, UNAVAILABLE } from './messages';
import { useMissionIntent } from '@/features/sharing/mission-intent';

import { PlansScreen } from './PlansScreen';
import { resetPurchasesForTests } from './purchases';

const mockRouter = { back: jest.fn(), replace: jest.fn() };
jest.mock('expo-router', () => ({ useRouter: () => mockRouter, useIsFocused: () => true }));
const mockDims = { width: 390, height: 844, scale: 3, fontScale: 1 };
jest.mock('react-native/Libraries/Utilities/useWindowDimensions', () => ({ __esModule: true, default: () => mockDims }));

type User = components['schemas']['User'];
const USER: User = {
  id: 'u1',
  email: 'a@b.test',
  email_confirmed: true,
  needs_terms: false,
  public_id: 'VPR123',
  preferred_callsign: 'VIPER 1',
  date_joined: '2026-11-19T00:00:00Z',
  subscription: null,
  subscription_ended_at: null,
  op_passes: [],
  live_locations: false, max_hosted_missions: 100,
};
const SQUAD = { plan: 'squad', source: 'test_store', expires_at: '2099-01-01T00:00:00Z', seats: 9, period: 'monthly' } as const;
const json = (status: number, body: unknown) => new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });

const mocked = Purchases as unknown as { getOfferings: jest.Mock; purchasePackage: jest.Mock; __store: { packages: unknown[] } };
const pkg = (identifier: string, priceString: string) => ({ identifier, product: { identifier, priceString } });
const fetchMock = jest.fn();
/** The server's answer to a refresh: the account as it stands after buying. */
let serverUser: User = USER;

beforeEach(async () => {
  jest.clearAllMocks();
  Object.assign(mockDims, { width: 390, height: 844 });
  resetPurchasesForTests();
  process.env.EXPO_PUBLIC_REVENUECAT_TEST_KEY = 'test_key';
  mocked.__store.packages = [
    pkg('rtap.squad.monthly', '$4.99'),
    pkg('rtap.squad.annual', '$49.99'),
    pkg('rtap.platoon.monthly', '$9.99'),
    pkg('rtap.pass.squad', '$5.99'),
  ];
  serverUser = USER;
  fetchMock.mockReset();
  fetchMock.mockImplementation(async () => json(200, serverUser));
  globalThis.fetch = fetchMock as unknown as typeof fetch;
  useAccount.setState({ ...DEFAULT_ACCOUNT, user: USER });
  useToast.setState({ toast: null });
  await saveTokens({
    access: 'a',
    refresh: 'r',
    access_expires_at: new Date(Date.now() + 15 * 60_000).toISOString(),
    refresh_expires_at: new Date(Date.now() + 30 * 24 * 3600_000).toISOString(),
  });
});

afterEach(() => {
  delete process.env.EXPO_PUBLIC_REVENUECAT_TEST_KEY;
});

/** Lets pending work (the store, the server) land inside act. */
const settle = () =>
  act(async () => {
    await new Promise((resolve) => setTimeout(resolve, 0));
  });

/** Opens Plans and lets its first loads (the offering, the server's refresh) land. */
async function openPlans() {
  await renderWithProviders(<PlansScreen />);
  await settle();
}

/** Presses and lets what it starts (a purchase, a restore) finish. */
async function press(element: Parameters<typeof fireEvent.press>[0]) {
  await fireEvent.press(element);
  await settle();
}

/** The buy button, whatever it says. */
const buyButton = () => within(screen.getByTestId('plans-buy')).getByRole('button');

it("lists the tiers with the store's prices, monthly or annual, and picks the first on offer", async () => {
  await openPlans();
  expect(await screen.findByLabelText('Squad, up to 9 members, $4.99 a month')).toBeTruthy();
  expect(screen.getByLabelText('Platoon, up to 30 members, $9.99 a month')).toBeTruthy();
  expect(screen.getByLabelText('Company, up to 120 members, not on offer')).toBeTruthy();
  expect(screen.getByLabelText('Squad, up to 9 members, $4.99 a month').props.accessibilityState).toMatchObject({ checked: true });
  expect(buyButton().props.accessibilityLabel).toBe('Subscribe to Squad, $4.99 a month');
  expect(within(buyButton()).getByText('SUBSCRIBE')).toBeTruthy();
  expect(screen.getByText('Renews monthly until you cancel. Cancel at least 24 hours before renewal in your Apple Account settings.')).toBeTruthy();
  expect(screen.getByLabelText('Free plan')).toBeTruthy();
  await fireEvent.press(screen.getByLabelText('Annual'));
  expect(await screen.findByLabelText('Squad, up to 9 members, $49.99 a year')).toBeTruthy();
  expect(buyButton().props.accessibilityLabel).toBe('Subscribe to Squad, $49.99 a year');
  expect(screen.getByText(/^Renews yearly/)).toBeTruthy();
});

it('shows Op Passes with how long one lasts, and buys the one picked', async () => {
  await openPlans();
  await fireEvent.press(await screen.findByLabelText('Op Pass'));
  expect(screen.getByTestId('plans-pass-card')).toBeTruthy();
  expect(screen.getByText("One-time purchase. Doesn't renew.")).toBeTruthy();
  expect(buyButton().props.accessibilityLabel).toBe('Buy Squad pass, $5.99');
  expect(within(buyButton()).getByText('BUY')).toBeTruthy();
  await press(buyButton());
  await waitFor(() => expect(mocked.purchasePackage).toHaveBeenCalledWith(expect.objectContaining({ identifier: 'rtap.pass.squad' }), null, null));
});

it('buys the tier picked: the server confirms, the account updates, and Plans stays open to say so', async () => {
  await openPlans();
  await fireEvent.press(await screen.findByLabelText('Platoon, up to 30 members, $9.99 a month'));
  expect(buyButton().props.accessibilityLabel).toBe('Subscribe to Platoon, $9.99 a month');
  serverUser = { ...USER, subscription: { ...SQUAD, plan: 'platoon', seats: 30 } };
  await press(buyButton());
  // The toast shows on Plans itself, which now marks what was bought.
  expect(await screen.findByText('Platoon is active. Start a mission to share it.')).toBeTruthy();
  expect(useToast.getState().toast).toMatchObject({ kind: 'info' });
  expect(mockRouter.back).not.toHaveBeenCalled();
  expect(mocked.purchasePackage).toHaveBeenCalledWith(expect.objectContaining({ identifier: 'rtap.platoon.monthly' }), null, null);
  expect(useAccount.getState().user?.subscription?.plan).toBe('platoon');
  expect(screen.getByLabelText('Platoon plan')).toBeTruthy();
  expect(buyButton().props.accessibilityLabel).toBe(CURRENT_PLAN);
});

it('opened to start sharing a mission: says so, and buying goes back for it to start, with no toast here', async () => {
  useMissionIntent.setState({ intent: null });
  await renderWithProviders(<PlansScreen startMissionId="m-1" />);
  await settle();
  expect(screen.getByText('To start sharing, pick a plan or an Op Pass. Only the host pays; teammates join free.')).toBeTruthy();
  serverUser = { ...USER, subscription: SQUAD };
  await press(buyButton());
  await waitFor(() => expect(mockRouter.back).toHaveBeenCalled());
  expect(useMissionIntent.getState().intent).toMatchObject({ missionId: 'm-1', action: 'start' });
  expect(useToast.getState().toast).toBeNull();
});

it('marks the plan in use, which it starts on and cannot buy again; another tier is a switch', async () => {
  serverUser = { ...USER, subscription: SQUAD };
  useAccount.setState({ user: serverUser });
  await openPlans();
  expect(await screen.findByText('CURRENT')).toBeTruthy();
  expect(screen.getByLabelText('Squad plan')).toBeTruthy();
  expect(buyButton().props.accessibilityLabel).toBe(CURRENT_PLAN);
  expect(buyButton().props.accessibilityState).toMatchObject({ disabled: true });
  await fireEvent.press(screen.getByLabelText('Platoon, up to 30 members, $9.99 a month'));
  expect(buyButton().props.accessibilityLabel).toBe('Switch to Platoon, $9.99 a month');
  expect(within(buyButton()).getByText('SWITCH')).toBeTruthy();
});

it("marks the plan in use only on its own period: monthly Squad isn't annual Squad, and it opens on the plan's period", async () => {
  serverUser = { ...USER, subscription: { ...SQUAD, period: 'annual' } };
  useAccount.setState({ user: serverUser });
  await openPlans();
  expect(await screen.findByLabelText('Squad, up to 9 members, $49.99 a year')).toBeTruthy();
  expect(screen.getByText('CURRENT')).toBeTruthy();
  await fireEvent.press(screen.getByLabelText('Monthly'));
  expect(await screen.findByLabelText('Squad, up to 9 members, $4.99 a month')).toBeTruthy();
  expect(screen.queryByText('CURRENT')).toBeNull();
  expect(buyButton().props.accessibilityLabel).toBe('Switch to Squad, $4.99 a month');
});

it('a free grant (no period) is current on both periods', async () => {
  serverUser = { ...USER, subscription: { ...SQUAD, source: 'admin', period: null } };
  useAccount.setState({ user: serverUser });
  await openPlans();
  expect(await screen.findByText('CURRENT')).toBeTruthy();
  await fireEvent.press(screen.getByLabelText('Annual'));
  expect(await screen.findByLabelText('Squad, up to 9 members, $49.99 a year')).toBeTruthy();
  expect(screen.getByText('CURRENT')).toBeTruthy();
});

it('the pill shows the plan in use, whichever it is, and follows the account', async () => {
  await openPlans();
  expect(screen.getByLabelText('Free plan')).toBeTruthy();
  for (const [plan, name, seats] of [['squad', 'Squad', 9], ['platoon', 'Platoon', 30], ['company', 'Company', 120], ['battalion', 'Battalion', 300]] as const) {
    await act(async () => useAccount.setState({ user: { ...USER, subscription: { ...SQUAD, plan, seats } } }));
    expect(screen.getByLabelText(`${name} plan`)).toBeTruthy();
    expect(screen.getByText(`${name.toUpperCase()} PLAN`)).toBeTruthy();
  }
  await act(async () => useAccount.setState({ user: USER }));
  expect(screen.getByLabelText('Free plan')).toBeTruthy();
});

it('the tier picked is marked in the selected amber, on one card only', async () => {
  await openPlans();
  const platoon = await screen.findByLabelText('Platoon, up to 30 members, $9.99 a month');
  await fireEvent.press(platoon);
  expect(screen.getByLabelText('Platoon, up to 30 members, $9.99 a month').props.className).toContain('border-accent bg-accent-selected');
  expect(screen.getByLabelText('Squad, up to 9 members, $4.99 a month').props.className).not.toContain('bg-accent-selected');
});

it('a cancelled purchase changes nothing and says nothing', async () => {
  mocked.purchasePackage.mockRejectedValueOnce({ code: '1', userCancelled: true });
  await openPlans();
  await screen.findByTestId('plans-buy');
  await press(buyButton());
  await waitFor(() => expect(mocked.purchasePackage).toHaveBeenCalled());
  expect(mockRouter.back).not.toHaveBeenCalled();
  expect(useToast.getState().toast).toBeNull();
});

it('a failed purchase says why and what to do', async () => {
  mocked.purchasePackage.mockRejectedValueOnce({ code: '2', message: 'The store had a problem.' });
  await openPlans();
  await screen.findByTestId('plans-buy');
  await press(buyButton());
  await waitFor(() =>
    expect(useToast.getState().toast).toMatchObject({
      kind: 'error',
      message: "The purchase didn't go through.",
      detail: 'The store had a problem. Try again, or check your store account.',
    }),
  );
});

it('asks for a confirmed email before buying', async () => {
  serverUser = { ...USER, email_confirmed: false };
  useAccount.setState({ user: serverUser });
  await openPlans();
  await screen.findByTestId('plans-buy');
  await press(buyButton());
  expect(useToast.getState().toast?.message).toBe(CONFIRM_EMAIL_FIRST);
  expect(mocked.purchasePackage).not.toHaveBeenCalled();
});

it('restore with nothing bought says so', async () => {
  await openPlans();
  await press(await screen.findByLabelText('Restore purchases'));
  await waitFor(() => expect(useToast.getState().toast?.message).toBe(NOTHING_TO_RESTORE));
  // Shown on Plans, where Restore was pressed.
  expect(screen.getByText(NOTHING_TO_RESTORE)).toBeTruthy();
});

it('offers to try again when the store cannot be reached', async () => {
  mocked.getOfferings.mockRejectedValueOnce(new Error('offline'));
  jest.spyOn(console, 'warn').mockImplementation(() => {});
  await openPlans();
  expect(await screen.findByText(LOAD_FAILED)).toBeTruthy();
  expect(screen.queryByTestId('plans-buy')).toBeNull();
  await press(screen.getByLabelText('Try again'));
  expect(await screen.findByLabelText('Squad, up to 9 members, $4.99 a month')).toBeTruthy();
});

it('says so in a build without purchases', async () => {
  delete process.env.EXPO_PUBLIC_REVENUECAT_TEST_KEY;
  await openPlans();
  expect(await screen.findByText(UNAVAILABLE)).toBeTruthy();
  expect(screen.queryByLabelText('Restore purchases')).toBeNull();
  expect(screen.getByLabelText('Terms')).toBeTruthy();
  expect(fetchMock).not.toHaveBeenCalled();
});

it('in landscape: the switch and terms on the left, the list and button on the right', async () => {
  Object.assign(mockDims, { width: 844, height: 390 });
  await openPlans();
  expect(await screen.findByTestId('plans-buy')).toBeTruthy();
  expect(within(screen.getByTestId('auth-aside')).getByLabelText('Op Pass')).toBeTruthy();
  expect(within(screen.getByTestId('auth-aside')).getByLabelText('Restore purchases')).toBeTruthy();
  expect(within(screen.getByTestId('auth-form')).getByTestId('plans-list')).toBeTruthy();
});

it('signed out, it asks to sign in', async () => {
  useAccount.setState({ user: null });
  await openPlans();
  await fireEvent.press(screen.getByLabelText('Sign in'));
  expect(mockRouter.replace).toHaveBeenCalledWith('/account/sign-in?from=menu');
});
