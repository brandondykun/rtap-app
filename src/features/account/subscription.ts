import type { components } from '@/lib/api/schema';

type User = components['schemas']['User'];
export type Subscription = components['schemas']['Subscription'];

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const YEAR_MS = 365 * 24 * 3600_000;
const two = (n: number) => String(n).padStart(2, '0');

export type Plan = Subscription['plan'];

/** Each tier's name, as the stores and the Account screen show it. */
export const PLAN_NAMES: Record<Plan, string> = { squad: 'Squad', platoon: 'Platoon', company: 'Company', battalion: 'Battalion' };

export type Period = NonNullable<Subscription['period']>;
/** How often a store subscription renews, as Account and Plans name it. */
export const PERIOD_NAMES: Record<Period, string> = { monthly: 'Monthly', annual: 'Annual' };

/** Whether a subscription is still running at `now`: one with no end (a lifetime grant) always is. */
const running = (sub: Subscription, now: number) => sub.expires_at === null || Date.parse(sub.expires_at) > now;

/** The user's subscription while it is still running, else null. */
export function activeSubscription(user: User | null, now: number): Subscription | null {
  const sub = user?.subscription ?? null;
  return sub && running(sub, now) ? sub : null;
}

/** "7 Dec 2026, 14:05" in the phone's time zone, 24-hour. */
export function formatDateTime(ts: number): string {
  const d = new Date(ts);
  return `${d.getDate()} ${MONTHS[d.getMonth()]} ${d.getFullYear()}, ${two(d.getHours())}:${two(d.getMinutes())}`;
}

/**
 * The Subscription row's words: "No subscription", or the tier ("Platoon · 30 players"; a store one with its period,
 * "Platoon Annual · 30 players") with when it ends: a test one
 * is on until turned off, a lifetime grant never ends.
 */
export function subscriptionText(sub: Subscription | null, now: number): { title: string; detail: string | null } {
  if (!sub || !running(sub, now)) return { title: 'No subscription', detail: null };
  const name = sub.period ? `${PLAN_NAMES[sub.plan]} ${PERIOD_NAMES[sub.period]}` : PLAN_NAMES[sub.plan];
  const title = `${name} · ${sub.seats} players`;
  const ends = sub.expires_at === null ? null : Date.parse(sub.expires_at);
  if (sub.source === 'dev') {
    // A test grant with minutes (to try a lapse) ends soon; one without stays on.
    const soon = ends !== null && ends - now < YEAR_MS;
    return { title, detail: soon ? `Test subscription, ends ${formatDateTime(ends)}` : 'Test subscription, on until you turn it off' };
  }
  if (ends === null) return { title, detail: 'Free, never ends' };
  return { title, detail: `Active until ${formatDateTime(ends)}` };
}
