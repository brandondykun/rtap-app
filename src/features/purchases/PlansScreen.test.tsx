import { act, fireEvent, screen, waitFor } from '@testing-library/react-native';
import Purchases from 'react-native-purchases';

import type { components } from '@/lib/api/schema';
import { saveTokens } from '@/lib/api/tokens';
import { DEFAULT_ACCOUNT, useAccount } from '@/stores/account';
import { useToast } from '@/stores/toast';
import { renderWithProviders } from '@/test-utils/render';

import { CONFIRM_EMAIL_FIRST, LOAD_FAILED, NOTHING_TO_RESTORE, UNAVAILABLE } from './messages';
import { PlansScreen } from './PlansScreen';
import { resetPurchasesForTests } from './purchases';

const mockRouter = { back: jest.fn(), replace: jest.fn() };
jest.mock('expo-router', () => ({ useRouter: () => mockRouter }));

type User = components['schemas']['User'];
const USER: User = {
  id: 'u1',
  email: 'a@b.test',
  email_confirmed: true,
  public_id: 'VPR123',
  preferred_callsign: 'VIPER 1',
  date_joined: '2026-11-19T00:00:00Z',
  subscription: null,
  subscription_ended_at: null,
  op_passes: [],
  live_locations: false,
};
const SQUAD = { plan: 'squad', source: 'test_store', expires_at: '2099-01-01T00:00:00Z', seats: 9 } as const;
const json = (status: number, body: unknown) => new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });

const mocked = Purchases as unknown as { getOfferings: jest.Mock; purchasePackage: jest.Mock; __store: { packages: unknown[] } };
const pkg = (identifier: string, priceString: string) => ({ identifier, product: { identifier, priceString } });
const fetchMock = jest.fn();
/** The server's answer to a refresh: the account as it stands after buying. */
let serverUser: User = USER;

beforeEach(async () => {
  jest.clearAllMocks();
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

it("shows the store's prices, monthly then annual, and Op Passes", async () => {
  await openPlans();
  expect(await screen.findByText('$4.99 / month')).toBeTruthy();
  expect(screen.getByText('$9.99 / month')).toBeTruthy();
  expect(screen.getAllByText('Not on offer')).toHaveLength(2);
  expect(screen.getByText('$5.99')).toBeTruthy();
  await fireEvent.press(screen.getByText('Annual'));
  expect(await screen.findByText('$49.99 / year')).toBeTruthy();
});

it('buys a plan: the server confirms, the account updates, and Plans closes', async () => {
  await openPlans();
  serverUser = { ...USER, subscription: SQUAD };
  await press(await screen.findByLabelText('Subscribe to Squad'));
  await waitFor(() => expect(mockRouter.back).toHaveBeenCalled());
  expect(mocked.purchasePackage).toHaveBeenCalledWith(expect.objectContaining({ identifier: 'rtap.squad.monthly' }), null, null);
  expect(useAccount.getState().user?.subscription).toEqual(SQUAD);
  expect(useToast.getState().toast).toMatchObject({ kind: 'info', message: 'Squad is active. Start a mission to share it.' });
});

it('marks the current tier and offers to switch the others', async () => {
  serverUser = { ...USER, subscription: SQUAD };
  useAccount.setState({ user: serverUser });
  await openPlans();
  expect(await screen.findByText('CURRENT')).toBeTruthy();
  expect(screen.queryByLabelText('Subscribe to Squad')).toBeNull();
  expect(screen.getByLabelText('Switch to Platoon')).toBeTruthy();
});

it('a cancelled purchase changes nothing and says nothing', async () => {
  mocked.purchasePackage.mockRejectedValueOnce({ code: '1', userCancelled: true });
  await openPlans();
  await press(await screen.findByLabelText('Buy Squad Op Pass'));
  await waitFor(() => expect(mocked.purchasePackage).toHaveBeenCalled());
  expect(mockRouter.back).not.toHaveBeenCalled();
  expect(useToast.getState().toast).toBeNull();
});

it('a failed purchase says why and what to do', async () => {
  mocked.purchasePackage.mockRejectedValueOnce({ code: '2', message: 'The store had a problem.' });
  await openPlans();
  await press(await screen.findByLabelText('Buy Squad Op Pass'));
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
  await press(await screen.findByLabelText('Subscribe to Squad'));
  expect(useToast.getState().toast?.message).toBe(CONFIRM_EMAIL_FIRST);
  expect(mocked.purchasePackage).not.toHaveBeenCalled();
});

it('restore with nothing bought says so', async () => {
  await openPlans();
  await press(await screen.findByLabelText('Restore purchases'));
  await waitFor(() => expect(useToast.getState().toast?.message).toBe(NOTHING_TO_RESTORE));
});

it('offers to try again when the store cannot be reached', async () => {
  mocked.getOfferings.mockRejectedValueOnce(new Error('offline'));
  jest.spyOn(console, 'warn').mockImplementation(() => {});
  await openPlans();
  expect(await screen.findByText(LOAD_FAILED)).toBeTruthy();
  await press(screen.getByLabelText('Try again'));
  expect(await screen.findByText('$4.99 / month')).toBeTruthy();
});

it('says so in a build without purchases', async () => {
  delete process.env.EXPO_PUBLIC_REVENUECAT_TEST_KEY;
  await openPlans();
  expect(await screen.findByText(UNAVAILABLE)).toBeTruthy();
  expect(screen.queryByLabelText('Restore purchases')).toBeNull();
  expect(fetchMock).not.toHaveBeenCalled();
});

it('signed out, it asks to sign in', async () => {
  useAccount.setState({ user: null });
  await openPlans();
  await fireEvent.press(screen.getByLabelText('Sign in'));
  expect(mockRouter.replace).toHaveBeenCalledWith('/account/sign-in?from=menu');
});
