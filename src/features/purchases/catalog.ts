import type { Plan } from '@/features/account/subscription';

/**
 * What the stores sell, by product id (the same convention as the server's `subscriptions/store.py`):
 * - App Store subscriptions `rtap.<tier>.monthly` / `rtap.<tier>.annual`; Google Play's `rtap.<tier>:monthly` /
 *   `rtap.<tier>:annual` (a subscription with base plans).
 * - Op Passes `rtap.pass.<tier>` in both stores.
 * The server decides access; these only lay out the Plans screen.
 */
export type Period = 'monthly' | 'annual';
export type Sold = { kind: 'subscription'; plan: Plan; period: Period } | { kind: 'op_pass'; plan: Plan };

export const PLANS: readonly Plan[] = ['squad', 'platoon', 'company', 'battalion'];

/** Players a mission on each tier may have, the host included: the server's defaults, for the Plans screen only. */
export const TIER_SEATS: Record<Plan, number> = { squad: 9, platoon: 30, company: 120, battalion: 300 };

const isPlan = (value: string): value is Plan => (PLANS as readonly string[]).includes(value);
const isPeriod = (value: string): value is Period => value === 'monthly' || value === 'annual';

/** What a store product id sells, or null for one this app doesn't know. */
export function sold(productId: string): Sold | null {
  const match = /^rtap\.(?:pass\.([a-z]+)|([a-z]+)[.:]([a-z]+))$/.exec(productId);
  if (!match) return null;
  const [, passPlan, plan, period] = match;
  if (passPlan !== undefined) return isPlan(passPlan) ? { kind: 'op_pass', plan: passPlan } : null;
  return isPlan(plan) && isPeriod(period) ? { kind: 'subscription', plan, period } : null;
}

/** A package from the store's offering, reduced to what the Plans screen shows and buys. */
export type Offer<P> = { sold: Sold; price: string; pkg: P };

/** The offering's packages as plans (by tier, then period) and Op Passes (by tier); unknown products are left out. */
export function arrange<P extends { product: { identifier: string; priceString: string } }>(packages: readonly P[]): {
  subscriptions: Partial<Record<Plan, Partial<Record<Period, Offer<P>>>>>;
  passes: Offer<P>[];
} {
  const subscriptions: Partial<Record<Plan, Partial<Record<Period, Offer<P>>>>> = {};
  const passes: Offer<P>[] = [];
  for (const pkg of packages) {
    const what = sold(pkg.product.identifier);
    if (!what) continue;
    const offer: Offer<P> = { sold: what, price: pkg.product.priceString, pkg };
    if (what.kind === 'op_pass') passes.push(offer);
    else subscriptions[what.plan] = { ...subscriptions[what.plan], [what.period]: offer };
  }
  passes.sort((a, b) => PLANS.indexOf(a.sold.plan) - PLANS.indexOf(b.sold.plan));
  return { subscriptions, passes };
}
