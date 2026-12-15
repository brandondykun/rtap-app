import { act, renderHook, waitFor } from '@testing-library/react-native';
import Purchases from 'react-native-purchases';

import type { components } from '@/lib/api/schema';
import { saveTokens } from '@/lib/api/tokens';
import { DEFAULT_ACCOUNT, useAccount } from '@/stores/account';

import { resetPurchasesForTests } from './purchases';
import { usePurchasesSync } from './use-purchases-sync';

const USER: components['schemas']['User'] = {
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
const json = (status: number, body: unknown) => new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });
const mocked = Purchases as unknown as { configure: jest.Mock; __store: { listeners: Set<(info: unknown) => void> } };
const fetchMock = jest.fn();
const info = (ids: string[], expiry: string | null) => ({ allPurchasedProductIdentifiers: ids, nonSubscriptionTransactions: [], latestExpirationDate: expiry, activeSubscriptions: [] });
/** RevenueCat reports the customer; what it starts (the server refresh) lands inside act. */
const tell = (value: unknown) =>
  act(async () => {
    mocked.__store.listeners.forEach((listener) => listener(value));
    await new Promise((resolve) => setTimeout(resolve, 0));
  });

beforeEach(async () => {
  jest.clearAllMocks();
  resetPurchasesForTests();
  mocked.__store.listeners.clear();
  process.env.EXPO_PUBLIC_REVENUECAT_TEST_KEY = 'test_key';
  fetchMock.mockReset();
  fetchMock.mockImplementation(async () => json(200, USER));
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
});

it('tells the server when what was bought changes, once per change', async () => {
  const { unmount } = await renderHook(() => usePurchasesSync());
  await waitFor(() => expect(mocked.__store.listeners.size).toBe(1));
  expect(mocked.configure).toHaveBeenCalledWith({ apiKey: 'test_key', appUserID: 'VPR123' });

  await tell(info([], null));
  expect(fetchMock).not.toHaveBeenCalled();
  await tell(info(['rtap.squad.monthly'], '2027-01-01T00:00:00Z'));
  await tell(info(['rtap.squad.monthly'], '2027-01-01T00:00:00Z'));
  await waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(1));
  // A renewal moves the expiry: the server hears of it.
  await tell(info(['rtap.squad.monthly'], '2027-02-01T00:00:00Z'));
  await waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(2));
  await unmount();
  expect(mocked.__store.listeners.size).toBe(0);
});

it('does nothing signed out, or in a build without purchases', async () => {
  useAccount.setState({ user: null });
  const signedOut = await renderHook(() => usePurchasesSync());
  await signedOut.unmount();
  delete process.env.EXPO_PUBLIC_REVENUECAT_TEST_KEY;
  useAccount.setState({ user: USER });
  await renderHook(() => usePurchasesSync());
  expect(mocked.configure).not.toHaveBeenCalled();
});

describe('when a store plan reaches its end', () => {
  const plan = (expires_at: string, source: 'test_store' | 'dev' = 'test_store') => ({ plan: 'squad' as const, source, expires_at, seats: 9, period: null });
  const wait = (ms: number) =>
    act(async () => {
      await jest.advanceTimersByTimeAsync(ms);
    });

  beforeEach(() => {
    jest.useFakeTimers({ now: new Date('2026-12-01T01:45:00Z') });
  });
  afterEach(() => {
    jest.useRealTimers();
  });

  it('asks the server whether it renewed, and keeps asking for a while if not yet', async () => {
    useAccount.setState({ user: { ...USER, subscription: plan('2026-12-01T01:50:00Z') } });
    // Not renewed at the first check (the account has no plan), renewed at the second.
    fetchMock.mockImplementationOnce(async () => json(200, { ...USER, subscription: null }));
    fetchMock.mockImplementationOnce(async () => json(200, { ...USER, subscription: plan('2026-12-01T01:55:00Z') }));
    const { unmount } = await renderHook(() => usePurchasesSync());

    await wait(5 * 60_000);
    expect(fetchMock).not.toHaveBeenCalled();
    await wait(5_000);
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(useAccount.getState().user?.subscription).toBeNull();
    await wait(55_000);
    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(useAccount.getState().user?.subscription?.expires_at).toBe('2026-12-01T01:55:00Z');
    // The new end replaces the old checks: nothing more until it comes.
    await wait(3 * 60_000);
    expect(fetchMock).toHaveBeenCalledTimes(2);
    await wait(65_000);
    expect(fetchMock).toHaveBeenCalledTimes(3);
    await unmount();
  });

  it('leaves plans the store has nothing to do with, and stops on sign-out', async () => {
    useAccount.setState({ user: { ...USER, subscription: plan('2026-12-01T01:50:00Z', 'dev') } });
    const dev = await renderHook(() => usePurchasesSync());
    await wait(10 * 60_000);
    expect(fetchMock).not.toHaveBeenCalled();
    await dev.unmount();

    useAccount.setState({ user: { ...USER, subscription: plan('2026-12-01T02:00:00Z') } });
    await renderHook(() => usePurchasesSync());
    await act(async () => useAccount.setState({ user: null }));
    await wait(60 * 60_000);
    expect(fetchMock).not.toHaveBeenCalled();
  });
});
