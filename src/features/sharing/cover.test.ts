import type { components } from '@/lib/api/schema';

import { biggerPasses, coverOf, optionName, startPlan } from './cover';

type User = components['schemas']['User'];
type OpPass = components['schemas']['OpPass'];
const NOW = Date.parse('2026-12-01T12:00:00Z');
const SEATS = { squad: 9, platoon: 30, company: 120, battalion: 300 } as const;
const pass = (id: string, plan: keyof typeof SEATS, over: Partial<OpPass> = {}): OpPass => ({
  id,
  plan,
  source: 'test_store',
  created_at: `2026-11-${10 + id.length}T00:00:00Z`,
  seats: SEATS[plan],
  mission: null,
  expires_at: null,
  ...over,
});
const user = (sub: keyof typeof SEATS | null, passes: OpPass[]): User => ({
  id: 'u',
  email: 'a@b.test',
  email_confirmed: true,
  needs_terms: false,
  public_id: 'PUB',
  date_joined: '2026-01-01T00:00:00Z',
  subscription: sub && { plan: sub, source: 'test_store', expires_at: '2099-01-01T00:00:00Z', seats: SEATS[sub], period: 'monthly' },
  subscription_ended_at: null,
  op_passes: passes,
  live_locations: false, max_hosted_missions: 100,
});

it('groups unused passes by tier, smallest first, using the oldest of each', () => {
  const cover = coverOf(user(null, [pass('p-new', 'platoon', { created_at: '2026-11-30T00:00:00Z' }), pass('s', 'squad'), pass('p-old', 'platoon', { created_at: '2026-11-01T00:00:00Z' })]), 'm', NOW);
  expect(cover.passes.map((p) => [p.plan, p.passId, p.count])).toEqual([
    ['squad', 's', 1],
    ['platoon', 'p-old', 2],
  ]);
});

it('a subscription and a pass that both fit: the host chooses', () => {
  const plan = startPlan(coverOf(user('squad', [pass('p', 'platoon')]), 'm', NOW), 3);
  expect(plan.kind).toBe('choose');
  expect(plan.kind === 'choose' && plan.options.map(optionName)).toEqual(['Squad Monthly', 'Platoon Op Pass']);
});

it('several passes and no subscription: the host chooses among those that fit', () => {
  const plan = startPlan(coverOf(user(null, [pass('s', 'squad'), pass('p', 'platoon'), pass('c', 'company')]), 'm', NOW), 12);
  expect(plan.kind === 'choose' && plan.options.map((o) => o.plan)).toEqual(['platoon', 'company']);
});

it('only the subscription fits: Start starts', () => {
  expect(startPlan(coverOf(user('squad', []), 'm', NOW), 3)).toEqual({ kind: 'direct' });
  expect(startPlan(coverOf(user('platoon', [pass('s', 'squad')]), 'm', NOW), 12)).toEqual({ kind: 'direct' });
});

it('a pass is never used without asking: even one pass that fits opens Start with…', () => {
  const only = startPlan(coverOf(user(null, [pass('s', 'squad')]), 'm', NOW), 3);
  expect(only.kind === 'choose' && only.options.map(optionName)).toEqual(['Squad Op Pass']);
  const topUp = startPlan(coverOf(user('squad', [pass('p', 'platoon')]), 'm', NOW), 12);
  expect(topUp.kind === 'choose' && topUp.options.map(optionName)).toEqual(['Platoon Op Pass']);
});

it('a pass already running on the mission: Start carries on with it', () => {
  const bound = pass('b', 'platoon', { mission: 'm', expires_at: '2026-12-02T00:00:00Z' });
  expect(startPlan(coverOf(user('squad', [bound, pass('c', 'company')]), 'm', NOW), 12)).toEqual({ kind: 'direct' });
});

it('too many players for anything: how many the most allows', () => {
  const spent = pass('b', 'platoon', { mission: 'm', expires_at: '2026-12-01T00:00:00Z' });
  expect(startPlan(coverOf(user('squad', [spent]), 'm', NOW), 12)).toEqual({ kind: 'over', players: 12, seats: 9 });
  expect(startPlan(coverOf(user(null, [pass('s', 'squad')]), 'm', NOW), 12)).toEqual({ kind: 'over', players: 12, seats: 9 });
  expect(startPlan(coverOf(user(null, []), 'm', NOW), 1)).toEqual({ kind: 'none' });
});

it('bigger passes: only tiers with more seats than now', () => {
  const cover = coverOf(user('squad', [pass('s', 'squad'), pass('p', 'platoon')]), 'm', NOW);
  expect(biggerPasses(cover, 9).map((p) => p.plan)).toEqual(['platoon']);
  expect(biggerPasses(cover, 30)).toEqual([]);
});
