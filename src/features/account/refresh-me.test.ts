import type { components } from '@/lib/api/schema';
import { termsAgreed } from '@/lib/api/client';
import { DEFAULT_ACCOUNT, useAccount } from '@/stores/account';

import { refreshMe } from './refresh-me';

type User = components['schemas']['User'];
const USER: User = {
  id: 'u1',
  email: 'a@b.test',
  email_confirmed: true,
  needs_terms: false,
  public_id: 'VPR123',
  preferred_callsign: 'VIPER 1',
  date_joined: '2026-11-19T00:00:00Z',
  subscription: null, subscription_ended_at: null, op_passes: [], live_locations: false, max_hosted_missions: 100,
};
const json = (status: number, body: unknown) => new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });

beforeEach(() => {
  useAccount.setState({ ...DEFAULT_ACCOUNT, user: USER });
});

it("stores the server's user", async () => {
  const subscription = { plan: 'battalion', source: 'dev', expires_at: '2026-12-07T14:05:00Z', seats: 300 } as const;
  globalThis.fetch = jest.fn(async () => json(200, { ...USER, subscription })) as unknown as typeof fetch;
  await refreshMe();
  expect(useAccount.getState().user?.subscription).toEqual(subscription);
});

it('keeps the stored user when offline', async () => {
  globalThis.fetch = jest.fn(() => Promise.reject(new TypeError('Network request failed'))) as unknown as typeof fetch;
  await refreshMe();
  expect(useAccount.getState().user).toEqual(USER);
});

it('drops an answer for someone who is no longer signed in', async () => {
  globalThis.fetch = jest.fn(async () => {
    useAccount.setState({ user: { ...USER, id: 'u2' } });
    return json(200, { ...USER, email: 'new@b.test' });
  }) as unknown as typeof fetch;
  await refreshMe();
  expect(useAccount.getState().user?.id).toBe('u2');
  expect(useAccount.getState().user?.email).toBe('a@b.test');
});

it("drops an answer sent before the account's agreement was recorded (it still says behind)", async () => {
  globalThis.fetch = jest.fn(async () => {
    termsAgreed();
    return json(200, { ...USER, needs_terms: true });
  }) as unknown as typeof fetch;
  await refreshMe();
  expect(useAccount.getState().user?.needs_terms).toBe(false);
});
