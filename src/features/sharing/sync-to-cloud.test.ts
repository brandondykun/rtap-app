/**
 * @jest-environment node
 */
import type { components } from '@/lib/api/schema';
import { makeTestContext } from '@/lib/db/test-database';
import { emptyUploadQueue } from '@/lib/sync/test-fixtures';

import * as api from './api';
import { copyMissionIn } from './copy-mission';
import { hostedMissionCount } from './start-mission';
import { syncLeaveCopy, syncToCloud, type SyncDeps } from './sync-to-cloud';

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
  needs_terms: false,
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

describe('hostedMissionCount', () => {
  const hosted = async (ctx: ReturnType<typeof makeTestContext>, id: string, state = 'active') => {
    await ctx.db.execute('INSERT OR REPLACE INTO ps_data__synced_missions (id, data) VALUES (?, ?)', [id, JSON.stringify({ name: id, created_at: 1, updated_at: 1, owner_public_id: 'PUB-1' })]);
    const row = { mission_id: id, public_id: 'PUB-1', callsign: 'ME', is_owner: 1, state, departure_reason: state === 'active' ? '' : 'kept_on_device', joined_at: '2026-11-01T00:00:00Z' };
    await ctx.db.execute('INSERT OR REPLACE INTO ps_data__synced_mission_members (id, data) VALUES (?, ?)', [`${id}-me`, JSON.stringify(row)]);
  };

  it('counts the missions hosted on the server; one taken off (Keep on this device only) no longer counts', async () => {
    const ctx = makeTestContext({ synced: true, allShared: false });
    await hosted(ctx, 'h1');
    await hosted(ctx, 'h2');
    expect(await hostedMissionCount(ctx, 'PUB-1')).toBe(2);

    // Kept on this device only: the owner's row turns departing, and the mission still syncs for its copy window.
    await hosted(ctx, 'h2', 'departing');
    expect(await hostedMissionCount(ctx, 'PUB-1')).toBe(1);

    // Hidden after its departure, its copy made.
    await ctx.db.execute('INSERT INTO departed_missions (id, mission_id, departed_at, created_at) VALUES (?, ?, ?, ?)', ['h1', 'h1', '', 1]);
    expect(await hostedMissionCount(ctx, 'PUB-1')).toBe(0);
  });
});

describe('Sync to cloud of a departure copy', () => {
  const ORIGINAL = '0aaaaaaa-1111-4111-8111-111111111111';
  const ITEM = '0bbbbbbb-1111-4111-8111-111111111111';
  const TOKEN = '0ccccccc-1111-4111-8111-111111111111';
  const server = (ctx: ReturnType<typeof makeTestContext>, table: string, id: string, data: Record<string, unknown>) =>
    ctx.db.execute(`INSERT OR REPLACE INTO ps_data__synced_${table} (id, data) VALUES (?, ?)`, [id, JSON.stringify(data)]);

  /** A device of the account that copied Op Gone (taken off the server) as its departure copy, then edited the copy. */
  async function deviceWithCopy(edit: string) {
    const ctx = makeTestContext({ synced: true, allShared: false });
    await server(ctx, 'missions', ORIGINAL, { name: 'Op Gone', created_at: 1, updated_at: 1, created_by: 'PUB-1', owner_public_id: 'PUB-1' });
    await server(ctx, 'map_items', ITEM, { mission_id: ORIGINAL, kind: 'point', geometry: '{"type":"Point","coordinates":[0,0]}', name: 'OP-1', created_at: 1, updated_at: 1 });
    const copy = await ctx.db.writeTransaction(async (tx) => {
      const id = await copyMissionIn(tx, ORIGINAL, { purpose: 'departure', token: TOKEN, userPublicId: 'PUB-1', now: 10 });
      await tx.execute('INSERT INTO departed_missions (id, mission_id, departed_at, created_at, copy_id, token) VALUES (?, ?, ?, ?, ?, ?)', [ORIGINAL, ORIGINAL, '', 10, id, TOKEN]);
      return id;
    });
    // Sync took the original away; the copy (personal, on this device only) stays.
    await ctx.db.execute('DELETE FROM ps_data__synced_map_items WHERE id = ?', [ITEM]);
    await ctx.db.execute('DELETE FROM ps_data__synced_missions WHERE id = ?', [ORIGINAL]);
    await ctx.db.execute('UPDATE map_items SET name = ?, updated_at = 20 WHERE mission_id = ?', [edit, copy]);
    await ctx.db.execute('INSERT INTO mission_view_state (id, mission_id, last_opened_at, updated_at) VALUES (?, ?, ?, ?)', ['vs', copy, 30, 30]);
    await emptyUploadQueue(ctx.db);
    return { ctx, copy };
  }

  it("goes up under the ids this device gave it, and the account's other devices keep their own copy and its edits", async () => {
    const a = await deviceWithCopy('OP-1 on A');
    const b = await deviceWithCopy('OP-1 on B');
    // Each device copied the departure under its own ids.
    expect(a.copy).not.toBe(b.copy);

    const result = syncToCloud(a.ctx, a.copy, deps(user()));
    let synced: { id: string }[] = [];
    while (synced.length === 0) {
      synced = await a.ctx.db.getAll<{ id: string }>('SELECT id FROM synced_missions');
      await new Promise((r) => setTimeout(r, 5));
    }
    const queued = (await a.ctx.db.getAll<{ data: string }>('SELECT data FROM ps_crud')).map((r) => JSON.parse(r.data) as { id: string; data?: Record<string, unknown> });
    await emptyUploadQueue(a.ctx.db);
    expect(await result).toEqual({ ok: true, value: null });

    // A: nothing renamed. The copy (and its point) synced as they were: its name, its edit, this device's view of it.
    expect(synced).toEqual([{ id: a.copy }]);
    const [point] = await a.ctx.db.getAll<{ id: string; name: string }>('SELECT id, name FROM map_items WHERE mission_id = ?', [a.copy]);
    expect(point.name).toBe('OP-1 on A');
    expect(queued.map((q) => q.id)).toEqual(expect.arrayContaining([a.copy, point.id]));
    expect(await a.ctx.db.getOptional('SELECT mission_id FROM mission_view_state WHERE id = ?', ['vs'])).toEqual({ mission_id: a.copy });
    expect(await a.ctx.db.getOptional('SELECT copy_id FROM departed_missions WHERE mission_id = ?', [ORIGINAL])).toEqual({ copy_id: a.copy });

    // B: sync brings A's synced mission down (its ids now shared there); B's own copy, and its edit, still show.
    await server(b.ctx, 'missions', a.copy, { name: 'Op Gone', created_at: 10, updated_at: 1, created_by: 'PUB-1', owner_public_id: 'PUB-1', sync_only: 1 });
    await server(b.ctx, 'map_items', point.id, { mission_id: a.copy, kind: 'point', geometry: '{"type":"Point","coordinates":[0,0]}', name: 'OP-1 on A', created_at: 1, updated_at: 20 });
    expect(await b.ctx.db.getOptional('SELECT name FROM missions WHERE id = ?', [b.copy])).toEqual({ name: 'Op Gone' });
    expect(await b.ctx.db.getAll('SELECT name FROM map_items WHERE mission_id = ?', [b.copy])).toEqual([{ name: 'OP-1 on B' }]);
    expect(await b.ctx.db.getAll('SELECT name FROM map_items WHERE mission_id = ?', [a.copy])).toEqual([{ name: 'OP-1 on A' }]);
  });

  it('any other personal mission keeps its id too', async () => {
    const ctx = await personalMission();
    const result = syncToCloud(ctx, M, deps(user()));
    await untilShared(ctx);
    await emptyUploadQueue(ctx.db);
    expect(await result).toEqual({ ok: true, value: null });
  });
});

describe('syncLeaveCopy (the copy a leave kept)', () => {
  it('with a subscription: synced, so it is on every device of the account', async () => {
    const ctx = await personalMission();

    expect(await syncLeaveCopy(ctx, M, deps(user()))).toBe(true);
    expect(await ctx.db.getAll('SELECT id FROM synced_missions')).toEqual([{ id: M }]);
  });

  it('without a subscription: stays on this device only, and /me is not asked', async () => {
    const ctx = await personalMission();
    const d = deps(user({ subscription: null }));

    expect(await syncLeaveCopy(ctx, M, d)).toBe(false);
    expect(d.refreshMe).not.toHaveBeenCalled();
    expect(await ctx.db.getAll('SELECT id FROM synced_missions')).toEqual([]);
  });

  it('an Op Pass alone: stays on this device only', async () => {
    const ctx = await personalMission();

    expect(await syncLeaveCopy(ctx, M, deps(user({ subscription: null, op_passes: [unusedPass] })))).toBe(false);
    expect(await ctx.db.getAll('SELECT id FROM synced_missions')).toEqual([]);
  });

  it('as many missions in the cloud as the server keeps: stays on this device only', async () => {
    const ctx = await personalMission();

    expect(await syncLeaveCopy(ctx, M, deps(user({ max_hosted_missions: 0 })))).toBe(false);
    expect(await ctx.db.getAll('SELECT id FROM synced_missions')).toEqual([]);
  });
});
