/**
 * @jest-environment node
 */
import type { components } from '@/lib/api/schema';
import { makeTestContext } from '@/lib/db/test-database';
import { emptyUploadQueue } from '@/lib/sync/test-fixtures';

import * as api from './api';
import { syncToCloud, type SyncDeps } from './sync-to-cloud';

jest.mock('@/features/sync/sync-controller', () => ({ syncLimits: jest.fn(() => mockLimits) }));
jest.mock('@/features/sync/problem-toast', () => ({ toastProblems: jest.fn(async () => {}) }));
jest.mock('./api', () => ({ ...jest.requireActual('./api'), startMissionOnServer: jest.fn() }));

type User = components['schemas']['User'];

const mockLimits = { max_upload_bytes: 1_000_000, max_upload_operations: 1000, fields: { missions: { name: 20 }, map_items: { name: 20 } } };
const M = '01111111-1111-4111-8111-111111111111';
const NOW = Date.parse('2026-11-30T12:00:00Z');
const HOUR = 3_600_000;

const user = (extra: Partial<User> = {}): User => ({
  id: 'u1',
  email: 'u1@test',
  email_confirmed: true,
  public_id: 'PUB-1',
  date_joined: '2026-01-01T00:00:00Z',
  subscription: { plan: 'squad', source: 'dev', expires_at: new Date(NOW + HOUR).toISOString(), seats: 9, period: null },
  subscription_ended_at: null,
  op_passes: [],
  live_locations: false,
  max_hosted_missions: 100,
  ...extra,
});
const unusedPass = { id: 'p1', plan: 'squad', source: 'dev', created_at: '2026-11-01T00:00:00Z', seats: 9, mission: null, expires_at: null } as User['op_passes'][number];

function deps(who: User | null, extra: Partial<SyncDeps> = {}): SyncDeps & { refreshMe: jest.Mock } {
  return { refreshMe: jest.fn(async () => {}), user: () => who, now: () => NOW, uploadWaitMs: 1000, ...extra } as SyncDeps & { refreshMe: jest.Mock };
}

async function personalMission(name = 'Op Iron') {
  const ctx = makeTestContext({ synced: true, allShared: false });
  await ctx.db.execute('INSERT INTO missions (id, name, created_by, created_at, updated_at) VALUES (?, ?, ?, 1, 1)', [M, name, 'device']);
  return ctx;
}

async function untilShared(ctx: ReturnType<typeof makeTestContext>) {
  const start = Date.now();
  while ((await ctx.db.getAll('SELECT id FROM synced_missions WHERE id = ?', [M])).length === 0) {
    if (Date.now() - start > 5000) throw new Error('never shared');
    await new Promise((r) => setTimeout(r, 5));
  }
}

beforeEach(() => jest.clearAllMocks());

describe('syncToCloud', () => {
  it('without a subscription: asks /me again, then refuses no_subscription, sharing nothing', async () => {
    const ctx = await personalMission();
    const d = deps(user({ subscription: null }));

    expect(await syncToCloud(ctx, M, d)).toEqual({ ok: false, error: { code: 'no_subscription', message: '' } });
    expect(d.refreshMe).toHaveBeenCalledTimes(1);
    expect(await ctx.db.getAll('SELECT id FROM synced_missions')).toEqual([]);
  });

  it('an Op Pass does not cover it: refused no_subscription', async () => {
    const ctx = await personalMission();
    const d = deps(user({ subscription: null, op_passes: [unusedPass] }));

    expect(await syncToCloud(ctx, M, d)).toEqual({ ok: false, error: { code: 'no_subscription', message: '' } });
    expect(await ctx.db.getAll('SELECT id FROM synced_missions')).toEqual([]);
  });

  it('a subscription /me only now knows of lets it sync', async () => {
    const ctx = await personalMission();
    let who = user({ subscription: null });
    const d = deps(null, { user: () => who });
    d.refreshMe.mockImplementation(async () => {
      who = user();
    });
    const result = syncToCloud(ctx, M, d);
    await untilShared(ctx);
    await emptyUploadQueue(ctx.db);
    expect(await result).toEqual({ ok: true, value: null });
  });

  it('shares the mission and waits for it to upload, and never starts it', async () => {
    const ctx = await personalMission();
    const d = deps(user());
    const result = syncToCloud(ctx, M, d);
    await untilShared(ctx);
    await emptyUploadQueue(ctx.db);

    expect(await result).toEqual({ ok: true, value: null });
    expect(d.refreshMe).not.toHaveBeenCalled();
    expect(api.startMissionOnServer).not.toHaveBeenCalled();
  });

  it('still uploading (offline): not_uploaded, and the mission stays shared', async () => {
    const ctx = await personalMission();
    expect(await syncToCloud(ctx, M, deps(user()))).toEqual({ ok: false, error: { code: 'not_uploaded', message: '' } });
    expect(await ctx.db.getAll('SELECT id FROM synced_missions')).toEqual([{ id: M }]);
  });

  it('at the cap of missions in the cloud: mission_limit, sharing nothing', async () => {
    const ctx = await personalMission();
    for (const id of ['h1', 'h2']) {
      const data = { name: id, created_at: 1, updated_at: 1, owner_public_id: 'PUB-1' };
      await ctx.db.execute('INSERT INTO ps_data__synced_missions (id, data) VALUES (?, ?)', [id, JSON.stringify(data)]);
    }

    expect(await syncToCloud(ctx, M, deps(user({ max_hosted_missions: 2 })))).toEqual({ ok: false, error: { code: 'mission_limit', message: '', data: { limit: 2 } } });
    expect(await ctx.db.getAll('SELECT id FROM synced_missions WHERE id = ?', [M])).toEqual([]);
  });

  it("a file that doesn't sync (email not confirmed): refused, nothing waits", async () => {
    const ctx = makeTestContext({ synced: false });
    await ctx.db.execute('INSERT INTO missions (id, name, created_by, created_at, updated_at) VALUES (?, ?, ?, 1, 1)', [M, 'Op Iron', 'device']);
    expect(await syncToCloud(ctx, M, deps(user()))).toEqual({ ok: false, error: { code: 'email_not_confirmed', message: '' } });
  });
});
