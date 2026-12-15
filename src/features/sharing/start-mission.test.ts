/**
 * @jest-environment node
 */
import type { components } from '@/lib/api/schema';
import { makeTestContext } from '@/lib/db/test-database';
import { emptyUploadQueue } from '@/lib/sync/test-fixtures';

import { canStart, startMission, uploadPersonal, type StartDeps } from './start-mission';

jest.mock('@/features/sync/sync-controller', () => ({ syncLimits: jest.fn(() => mockLimits) }));
jest.mock('@/features/sync/problem-toast', () => ({ toastProblems: jest.fn(async () => {}) }));

type User = components['schemas']['User'];
type OpPass = User['op_passes'][number];

const mockLimits = { max_upload_bytes: 1_000_000, max_upload_operations: 1000, fields: { missions: { name: 20 }, map_items: { name: 20 } } };
const M = '01111111-1111-4111-8111-111111111111';
const NOW = Date.parse('2026-11-30T12:00:00Z');
const HOUR = 3_600_000;

const user = (extra: Partial<User> = {}): User => ({
  id: 'u1',
  email: 'u1@test',
  email_confirmed: true,
  needs_terms: false,
  public_id: 'PUB-1',
  date_joined: '2026-01-01T00:00:00Z',
  subscription: { plan: 'squad', source: 'dev', expires_at: new Date(NOW + HOUR).toISOString(), seats: 9, period: null },
  subscription_ended_at: null,
  op_passes: [],
  live_locations: false, max_hosted_missions: 100,
  ...extra,
});
const pass = (extra: Partial<OpPass> = {}): OpPass => ({ id: 'p1', plan: 'squad', source: 'dev', created_at: '2026-11-01T00:00:00Z', seats: 9, mission: null, expires_at: null, ...extra });

const running = { state: 'running', running: true, started_at: null, ended_at: null, runs_until: null, players: 1, seats: 9, op_pass_expires_at: null, op_pass_plan: null, op_pass_ends_sharing: false } as const;

function deps(who: User | null, extra: Partial<StartDeps> = {}): StartDeps & { start: jest.Mock; refreshMe: jest.Mock } {
  return {
    start: jest.fn(async () => ({ ok: true as const, value: running })),
    refreshMe: jest.fn(async () => {}),
    user: () => who,
    now: () => NOW,
    uploadWaitMs: 1000,
    ...extra,
  } as StartDeps & { start: jest.Mock; refreshMe: jest.Mock };
}

/** Waits until the mission has been shared (its copy is in the synced tables), however long that takes under load. */
async function untilShared(ctx: ReturnType<typeof makeTestContext>, id?: string) {
  const start = Date.now();
  const sql = id ? 'SELECT id FROM synced_missions WHERE id = ?' : 'SELECT id FROM synced_missions';
  while ((await ctx.db.getAll(sql, id ? [id] : [])).length === 0) {
    if (Date.now() - start > 5000) throw new Error('never shared');
    await new Promise((r) => setTimeout(r, 5));
  }
}

/** A synced file with a personal mission (only on this phone) named `name`. */
async function personalMission(name = 'Op Iron') {
  const ctx = makeTestContext({ synced: true, allShared: false });
  await ctx.db.execute('INSERT INTO missions (id, name, created_by, created_at, updated_at) VALUES (?, ?, ?, 1, 1)', [M, name, 'device']);
  return ctx;
}

describe('canStart', () => {
  it.each<[string, User | null, boolean]>([
    ['signed out', null, false],
    ['subscribed', user(), true],
    ['nothing', user({ subscription: null }), false],
    ['an unused Op Pass', user({ subscription: null, op_passes: [pass()] }), true],
    ["this mission's Op Pass, still running", user({ subscription: null, op_passes: [pass({ mission: M, expires_at: new Date(NOW + HOUR).toISOString() })] }), true],
    ["this mission's Op Pass, run out", user({ subscription: null, op_passes: [pass({ mission: M, expires_at: new Date(NOW - 1).toISOString() })] }), false],
    ["another mission's Op Pass", user({ subscription: null, op_passes: [pass({ mission: 'other', expires_at: new Date(NOW + HOUR).toISOString() })] }), false],
  ])('%s', (_, who, expected) => {
    expect(canStart(who, M, NOW)).toBe(expected);
  });
});

describe('startMission', () => {
  it('with nothing to start with, asks /me again, then refuses without sharing anything', async () => {
    const ctx = await personalMission();
    const d = deps(user({ subscription: null }));

    expect(await startMission(ctx, M, d)).toEqual({ ok: false, error: { code: 'no_entitlement', message: '' } });

    expect(d.refreshMe).toHaveBeenCalledTimes(1);
    expect(d.start).not.toHaveBeenCalled();
    expect(await ctx.db.getAll('SELECT id FROM synced_missions')).toEqual([]);
  });

  it('at the hosted missions limit, refuses before sharing anything; missions joined do not count', async () => {
    const ctx = await personalMission();
    // Two hosted (as sync brought them), one joined.
    for (const [id, owner] of [['h1', 'PUB-1'], ['h2', 'PUB-1'], ['j1', 'OTHER']]) {
      const data = { name: id, created_at: 1, updated_at: 1, owner_public_id: owner };
      await ctx.db.execute('INSERT INTO ps_data__synced_missions (id, data) VALUES (?, ?)', [id, JSON.stringify(data)]);
    }
    const d = deps(user({ max_hosted_missions: 2 }));

    expect(await startMission(ctx, M, d)).toEqual({ ok: false, error: { code: 'mission_limit', message: '', data: { limit: 2 } } });
    expect(d.start).not.toHaveBeenCalled();
    expect(await ctx.db.getAll('SELECT id FROM local_missions WHERE id = ?', [M])).toEqual([{ id: M }]);
    expect(await ctx.db.getAll('SELECT mission_id FROM sync_copied_missions')).toEqual([]);

    // One more allowed: it shares.
    const shared = startMission(ctx, M, deps(user({ max_hosted_missions: 3 })));
    await untilShared(ctx, M);
    await emptyUploadQueue(ctx.db);
    expect(await shared).toEqual({ ok: true, value: running });
  });

  it('a purchase /me only now knows of lets it start', async () => {
    const ctx = await personalMission();
    let who = user({ subscription: null });
    const d = deps(null, { user: () => who });
    d.refreshMe.mockImplementation(async () => {
      who = user({ subscription: null, op_passes: [pass()] });
    });
    const shared = startMission(ctx, M, d);
    await untilShared(ctx);
    await emptyUploadQueue(ctx.db);

    expect(await shared).toEqual({ ok: true, value: running });
  });

  it('shares a personal mission, waits for it to upload, then starts it', async () => {
    const ctx = await personalMission();
    const d = deps(user());
    const result = startMission(ctx, M, d);
    // Shared: its copy waits to upload, and the server isn't asked before it has.
    await untilShared(ctx);
    expect(await ctx.db.getAll('SELECT id FROM synced_missions')).toEqual([{ id: M }]);
    expect(d.start).not.toHaveBeenCalled();

    await emptyUploadQueue(ctx.db);

    expect(await result).toEqual({ ok: true, value: running });
    expect(d.start).toHaveBeenCalledWith(M, null);
    // Started: the account is asked again, so a pass used shows as used.
    expect(d.refreshMe).toHaveBeenCalled();
  });

  it('still uploading (offline): says so, and the mission stays shared for the next Start', async () => {
    const ctx = await personalMission();
    const d = deps(user());

    expect(await startMission(ctx, M, d)).toEqual({ ok: false, error: { code: 'not_uploaded', message: '' } });
    expect(d.start).not.toHaveBeenCalled();

    await emptyUploadQueue(ctx.db);
    expect(await startMission(ctx, M, d)).toEqual({ ok: true, value: running });
  });

  it('a row the server would refuse: recorded and shown, and nothing is shared', async () => {
    const ctx = await personalMission('A name much too long for the limit');
    const d = deps(user());

    expect(await startMission(ctx, M, d)).toEqual({ ok: false, error: { code: 'needs_fixing', message: '' } });

    expect(await ctx.db.getAll('SELECT id, code, field FROM sync_problems')).toEqual([{ id: M, code: 'too_long', field: 'name' }]);
    expect(await ctx.db.getAll('SELECT id FROM synced_missions')).toEqual([]);
    expect(d.start).not.toHaveBeenCalled();
  });

  it("passes on the server's refusal", async () => {
    const ctx = makeTestContext({ synced: true });
    await ctx.db.execute('INSERT INTO missions (id, name, created_at, updated_at) VALUES (?, ?, 1, 1)', [M, 'Shared']);
    await emptyUploadQueue(ctx.db);
    const refusal = { ok: false as const, error: { code: 'over_seat_cap', message: 'No.', data: { players: 10, seats: 9 } } };
    const d = deps(user(), { start: jest.fn(async () => refusal) });

    expect(await startMission(ctx, M, d)).toEqual(refusal);
  });
});

describe('uploadPersonal (the personal half of Start, and all of Sync to cloud)', () => {
  it('shares a personal mission and waits for it to upload, without asking the server to start it', async () => {
    const ctx = await personalMission();
    const d = deps(user());
    const result = uploadPersonal(ctx, M, d);
    await untilShared(ctx, M);
    await emptyUploadQueue(ctx.db);

    expect(await result).toEqual({ ok: true, value: null });
    expect(d.start).not.toHaveBeenCalled();
  });
});
