import type { components } from '@/lib/api/schema';

import { activeSubscription, subscriptionText } from './subscription';

const NOW = new Date(2026, 10, 23, 12, 0).getTime();
const sub = (expires: Date): components['schemas']['Subscription'] => ({ plan: 'team', source: 'dev', expires_at: expires.toISOString() });
const user = (subscription: components['schemas']['Subscription'] | null) => ({ subscription }) as components['schemas']['User'];

it('says No subscription when there is none', () => {
  expect(subscriptionText(null, NOW)).toEqual({ title: 'No subscription', detail: null });
});

it('says Team and when an active one ends, in local time', () => {
  expect(subscriptionText(sub(new Date(2026, 11, 7, 14, 5)), NOW)).toEqual({ title: 'Team', detail: 'Active until 7 Dec 2026, 14:05' });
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
