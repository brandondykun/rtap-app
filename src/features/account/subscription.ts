import type { components } from '@/lib/api/schema';

type User = components['schemas']['User'];
export type Subscription = components['schemas']['Subscription'];

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const two = (n: number) => String(n).padStart(2, '0');

/** The user's subscription while it is still running, else null. */
export function activeSubscription(user: User | null, now: number): Subscription | null {
  const sub = user?.subscription ?? null;
  return sub && Date.parse(sub.expires_at) > now ? sub : null;
}

/** "7 Dec 2026, 14:05" in the phone's time zone, 24-hour. */
export function formatDateTime(ts: number): string {
  const d = new Date(ts);
  return `${d.getDate()} ${MONTHS[d.getMonth()]} ${d.getFullYear()}, ${two(d.getHours())}:${two(d.getMinutes())}`;
}

/** The Subscription row's words: "No subscription", or "Team" with when it ends (a test one: until turned off). */
export function subscriptionText(sub: Subscription | null, now: number): { title: string; detail: string | null } {
  const expires = sub ? Date.parse(sub.expires_at) : NaN;
  if (!sub || !(expires > now)) return { title: 'No subscription', detail: null };
  if (sub.source === 'dev') return { title: 'Team', detail: 'Test subscription, on until you turn it off' };
  return { title: 'Team', detail: `Active until ${formatDateTime(expires)}` };
}
