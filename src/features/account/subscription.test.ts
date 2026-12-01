import type { components } from '@/lib/api/schema';

import { activeSubscription, subscriptionText } from './subscription';

const NOW = new Date(2026, 10, 23, 12, 0).getTime();
type Sub = components['schemas']['Subscription'];
const sub = (expires: Date | null, source: 'admin' | 'dev' = 'admin', plan: Sub['plan'] = 'battalion', seats = 300): Sub => ({
  plan,
  source,
  expires_at: expires && expires.toISOString(),
  seats,
  period: null,
});
const user = (subscription: components['schemas']['Subscription'] | null) => ({ subscription }) as components['schemas']['User'];

it('says No subscription when there is none', () => {
  expect(subscriptionText(null, NOW)).toEqual({ title: 'No subscription', detail: null });
});

it('names the tier and its players, and when an active one ends, in local time', () => {
  expect(subscriptionText(sub(new Date(2026, 11, 7, 14, 5), 'admin', 'platoon', 30), NOW)).toEqual({
    title: 'Platoon · 30 players',
    detail: 'Active until 7 Dec 2026, 14:05',
  });
});

it('names how often a store plan renews', () => {
  const store = { ...sub(new Date(2026, 11, 7, 14, 5), 'admin', 'squad', 9), source: 'test_store' as const };
  expect(subscriptionText({ ...store, period: 'monthly' }, NOW).title).toBe('Squad Monthly · 9 players');
  expect(subscriptionText({ ...store, period: 'annual' }, NOW).title).toBe('Squad Annual · 9 players');
});

it('says a lifetime grant never ends', () => {
  expect(subscriptionText(sub(null), NOW)).toEqual({ title: 'Battalion · 300 players', detail: 'Free, never ends' });
});

it('says a test subscription is on until turned off, not when it ends', () => {
  expect(subscriptionText(sub(new Date(2036, 10, 23), 'dev'), NOW)).toEqual({ title: 'Battalion · 300 players', detail: 'Test subscription, on until you turn it off' });
});

it('says when a short test subscription ends', () => {
  expect(subscriptionText(sub(new Date(2026, 10, 23, 12, 1), 'dev', 'squad', 9), NOW)).toEqual({
    title: 'Squad · 9 players',
    detail: 'Test subscription, ends 23 Nov 2026, 12:01',
  });
});

it('treats an expired one as none', () => {
  expect(subscriptionText(sub(new Date(2026, 10, 23, 11, 0)), NOW)).toEqual({ title: 'No subscription', detail: null });
});

it('activeSubscription is null when missing or ended', () => {
  const live = sub(new Date(2026, 11, 7));
  expect(activeSubscription(null, NOW)).toBeNull();
  expect(activeSubscription(user(null), NOW)).toBeNull();
  expect(activeSubscription(user(sub(new Date(NOW))), NOW)).toBeNull();
  expect(activeSubscription(user(live), NOW)).toEqual(live);
});

it('activeSubscription keeps one with no end', () => {
  const lifetime = sub(null);
  expect(activeSubscription(user(lifetime), NOW)).toEqual(lifetime);
});
