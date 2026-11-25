import type { components } from '@/lib/api/schema';

import { activeSubscription, subscriptionText } from './subscription';

const NOW = new Date(2026, 10, 23, 12, 0).getTime();
const sub = (expires: Date, source: 'admin' | 'dev' = 'admin'): components['schemas']['Subscription'] => ({ plan: 'team', source, expires_at: expires.toISOString() });
const user = (subscription: components['schemas']['Subscription'] | null) => ({ subscription }) as components['schemas']['User'];

it('says No subscription when there is none', () => {
  expect(subscriptionText(null, NOW)).toEqual({ title: 'No subscription', detail: null });
});

it('says Team and when an active one ends, in local time', () => {
  expect(subscriptionText(sub(new Date(2026, 11, 7, 14, 5)), NOW)).toEqual({ title: 'Team', detail: 'Active until 7 Dec 2026, 14:05' });
});

it('says a test subscription is on until turned off, not when it ends', () => {
  expect(subscriptionText(sub(new Date(2036, 10, 23), 'dev'), NOW)).toEqual({ title: 'Team', detail: 'Test subscription, on until you turn it off' });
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
