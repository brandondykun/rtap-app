import { Platform } from 'react-native';
import Purchases from 'react-native-purchases';

import type { components } from '@/lib/api/schema';
import { saveTokens } from '@/lib/api/tokens';
import { DEFAULT_ACCOUNT, useAccount } from '@/stores/account';

import { asCustomer, buy, purchasesKey, purchasesSignature, refreshAccess, resetPurchasesForTests, restore } from './purchases';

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
const SQUAD = { plan: 'squad', source: 'test_store', expires_at: '2027-01-01T00:00:00Z', seats: 9 } as const;
const json = (status: number, body: unknown) => new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });

const mocked = Purchases as unknown as {
  [K in 'configure' | 'logIn' | 'purchasePackage' | 'restorePurchases' | 'getCustomerInfo']: jest.Mock;
} & { __store: { info: { activeSubscriptions: string[] } } };
const fetchMock = jest.fn();
const pkg = (identifier: string) => ({ identifier, product: { identifier, priceString: '$4.99' } }) as never;

beforeEach(async () => {
  jest.clearAllMocks();
  resetPurchasesForTests();
  process.env.EXPO_PUBLIC_REVENUECAT_TEST_KEY = 'test_key';
  mocked.__store.info.activeSubscriptions = [];
  fetchMock.mockReset();
  globalThis.fetch = fetchMock as unknown as typeof fetch;
  useAccount.setState({ ...DEFAULT_ACCOUNT, user: USER });
  await saveTokens({
    access: 'a',
    refresh: 'r',
    access_expires_at: new Date(Date.now() + 15 * 60_000).toISOString(),
    refresh_expires_at: new Date(Date.now() + 30 * 24 * 3600_000).toISOString(),
  });
});

afterEach(() => {
  delete process.env.EXPO_PUBLIC_REVENUECAT_TEST_KEY;
  delete process.env.EXPO_PUBLIC_REVENUECAT_IOS_KEY;
});

describe('purchasesKey', () => {
  it("uses the Test Store key in a development build, else the platform's", () => {
    expect(purchasesKey()).toBe('test_key');
    delete process.env.EXPO_PUBLIC_REVENUECAT_TEST_KEY;
    expect(purchasesKey()).toBeNull();
    process.env.EXPO_PUBLIC_REVENUECAT_IOS_KEY = 'appl_key';
    expect(purchasesKey()).toBe(Platform.OS === 'ios' ? 'appl_key' : null);
  });
});

it('configures RevenueCat for the account once, and switches when another signs in', async () => {
  await asCustomer('VPR123');
  await asCustomer('VPR123');
  expect(mocked.configure).toHaveBeenCalledTimes(1);
  expect(mocked.configure).toHaveBeenCalledWith({ apiKey: 'test_key', appUserID: 'VPR123' });
  await asCustomer('OTHER1');
  expect(mocked.logIn).toHaveBeenCalledWith('OTHER1');
});

it('buys, then the server confirms and the account updates', async () => {
  fetchMock.mockResolvedValue(json(200, { ...USER, subscription: SQUAD }));
  expect(await buy('VPR123', pkg('rtap.squad.monthly'))).toEqual({ kind: 'done' });
  expect(mocked.purchasePackage).toHaveBeenCalledWith(expect.objectContaining({ identifier: 'rtap.squad.monthly' }), null, null);
  const request = fetchMock.mock.calls[0][0] as Request;
  expect(request.method).toBe('POST');
  expect(request.url).toMatch(/\/api\/v1\/subscriptions\/refresh\/$/);
  expect(useAccount.getState().user?.subscription).toEqual(SQUAD);
});

it('a cancelled purchase asks nothing of the server', async () => {
  mocked.purchasePackage.mockRejectedValueOnce({ code: '1', userCancelled: true, message: 'Purchase was cancelled.' });
  expect(await buy('VPR123', pkg('rtap.squad.monthly'))).toEqual({ kind: 'cancelled' });
  expect(fetchMock).not.toHaveBeenCalled();
});

it('reports a purchase waiting for approval, and a failed one with the store reason', async () => {
  mocked.purchasePackage.mockRejectedValueOnce({ code: '20', message: 'Pending.' });
  expect(await buy('VPR123', pkg('rtap.squad.monthly'))).toEqual({ kind: 'pending' });
  mocked.purchasePackage.mockRejectedValueOnce({ code: '2', message: 'The store had a problem.' });
  expect(await buy('VPR123', pkg('rtap.squad.monthly'))).toEqual({ kind: 'failed', message: 'The store had a problem.' });
});

it('a purchase the server cannot confirm yet is still bought', async () => {
  fetchMock.mockResolvedValue(json(503, { code: 'store_unavailable', detail: 'Try again.' }));
  const result = await buy('VPR123', pkg('rtap.pass.squad'));
  expect(result.kind).toBe('unconfirmed');
});

it('on Google Play, switching tiers replaces the current subscription', async () => {
  const os = Platform.OS;
  Platform.OS = 'android';
  try {
    mocked.__store.info.activeSubscriptions = ['rtap.squad:monthly'];
    fetchMock.mockResolvedValue(json(200, USER));
    await buy('VPR123', pkg('rtap.platoon:monthly'));
    expect(mocked.purchasePackage).toHaveBeenLastCalledWith(expect.anything(), null, { oldProductIdentifier: 'rtap.squad:monthly' });
    await buy('VPR123', pkg('rtap.pass.squad'));
    expect(mocked.purchasePackage).toHaveBeenLastCalledWith(expect.anything(), null, null);
  } finally {
    Platform.OS = os;
  }
});

it('restores, then the server confirms', async () => {
  fetchMock.mockResolvedValue(json(200, { ...USER, subscription: SQUAD }));
  expect(await restore('VPR123')).toEqual({ kind: 'done' });
  expect(mocked.restorePurchases).toHaveBeenCalled();
  expect(useAccount.getState().user?.subscription).toEqual(SQUAD);
});

it("drops the server's answer when someone else signed in meanwhile", async () => {
  fetchMock.mockImplementation(async () => {
    useAccount.setState({ user: { ...USER, id: 'u2' } });
    return json(200, { ...USER, subscription: SQUAD });
  });
  await refreshAccess();
  expect(useAccount.getState().user?.subscription).toBeNull();
});

it('a customer who never bought anything has no signature', () => {
  const info = (ids: string[], expiry: string | null) =>
    ({ allPurchasedProductIdentifiers: ids, nonSubscriptionTransactions: [], latestExpirationDate: expiry }) as never;
  expect(purchasesSignature(info([], null))).toBe('');
  expect(purchasesSignature(info(['rtap.squad.monthly'], '2027-01-01'))).not.toBe(purchasesSignature(info(['rtap.squad.monthly'], '2027-02-01')));
});
