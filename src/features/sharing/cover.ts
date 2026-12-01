import { activeSubscription, PERIOD_NAMES, PLAN_NAMES, type Plan, type Period } from '@/features/account/subscription';
import type { components } from '@/lib/api/schema';

type User = components['schemas']['User'];

/** What can cover a mission: the host's subscription, or one tier of their unused Op Passes (`passId`: the oldest). */
export type CoverOption =
  | { kind: 'subscription'; plan: Plan; seats: number; period: Period | null }
  | { kind: 'pass'; plan: Plan; seats: number; passId: string; count: number };

/** The host's cover for a mission, as `/me` last said: an Op Pass already running on it, their subscription, their unused passes. */
export type Cover = {
  bound: { plan: Plan; seats: number; expiresAt: string } | null;
  subscription: Extract<CoverOption, { kind: 'subscription' }> | null;
  /** One per tier, smallest first. */
  passes: Extract<CoverOption, { kind: 'pass' }>[];
};

export function coverOf(user: User | null, missionId: string, now: number): Cover {
  if (!user) return { bound: null, subscription: null, passes: [] };
  const sub = activeSubscription(user, now);
  const boundPass = user.op_passes.find((p) => p.mission === missionId && p.expires_at !== null && Date.parse(p.expires_at) > now);
  const byPlan = new Map<Plan, Extract<CoverOption, { kind: 'pass' }>>();
  const unused = user.op_passes.filter((p) => p.mission === null && p.expires_at === null).sort((a, b) => Date.parse(a.created_at) - Date.parse(b.created_at));
  for (const p of unused) {
    const tier = byPlan.get(p.plan);
    if (tier) tier.count += 1;
    else byPlan.set(p.plan, { kind: 'pass', plan: p.plan, seats: p.seats, passId: p.id, count: 1 });
  }
  return {
    bound: boundPass && boundPass.expires_at ? { plan: boundPass.plan, seats: boundPass.seats, expiresAt: boundPass.expires_at } : null,
    subscription: sub ? { kind: 'subscription', plan: sub.plan, seats: sub.seats, period: sub.period } : null,
    passes: [...byPlan.values()].sort((a, b) => a.seats - b.seats),
  };
}

/**
 * What Start does for `players`. An Op Pass is only ever used on purpose, so the host always knows when its 72 hours start:
 * - `direct`: start with what already covers it (the pass already on it, or the subscription when no pass fits).
 * - `choose`: Start with… opens, whenever a pass of theirs fits, even just one: `options` (each fits) are their
 *   subscription, if it fits, and their passes that do.
 * - `over`: nothing they have fits the players; `seats` is the most anything allows (remove players, or get more).
 * - `none`: nothing to start with at all.
 */
export type StartPlan =
  | { kind: 'direct' }
  | { kind: 'choose'; options: CoverOption[] }
  | { kind: 'over'; players: number; seats: number }
  | { kind: 'none' };

export function startPlan(cover: Cover, players: number): StartPlan {
  const fittingPasses = cover.passes.filter((p) => p.seats >= players);
  const held = Math.max(cover.bound?.seats ?? 0, cover.subscription?.seats ?? 0);
  // A pass already running on it: Start carries on with it (a bigger one can be added once running).
  if (cover.bound && held >= players) return { kind: 'direct' };
  const options: CoverOption[] = [...(cover.subscription && cover.subscription.seats >= players ? [cover.subscription] : []), ...fittingPasses];
  if (fittingPasses.length > 0) return { kind: 'choose', options };
  if (options.length === 1) return { kind: 'direct' };
  const most = Math.max(held, ...cover.passes.map((p) => p.seats));
  if (most > 0) return { kind: 'over', players, seats: most };
  return { kind: 'none' };
}

/** The host's unused passes with more seats than the running mission has now: what Use an Op Pass offers. */
export const biggerPasses = (cover: Cover, seats: number) => cover.passes.filter((p) => p.seats > seats);

/** An option's name: "Squad Monthly" (a free grant: "Squad"), or "Platoon Op Pass". */
export function optionName(option: CoverOption): string {
  if (option.kind === 'pass') return `${PLAN_NAMES[option.plan]} Op Pass`;
  return option.period ? `${PLAN_NAMES[option.plan]} ${PERIOD_NAMES[option.period]}` : PLAN_NAMES[option.plan];
}
