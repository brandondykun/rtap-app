/**
 * @jest-environment node
 */
import { firstValueFrom } from 'rxjs';

import { observeMissionSummaries } from '@/features/missions/repository';
import type { AppDb } from '@/lib/db/app-db';
import { insertRows } from '@/lib/db/insert-rows';
import { makeTestContext } from '@/lib/db/test-database';
import { createSqlTestDb, sqlTestPowerSync } from '@/lib/db/sql-test-db';
import { createConnector } from '@/lib/sync/connector';
import { emptyUploadQueue } from '@/lib/sync/test-fixtures';

import * as api from './api';
import { copyId, copyMission } from './copy-mission';
import { checkDepartures, COPY_KEPT, departingInUpload, leave, watchDepartures } from './departures';
import { observeNotices } from './notices';

jest.mock('./api', () => {
  const actual = jest.requireActual('./api');
  return { ...actual, myDepartures: jest.fn(), ackDeparture: jest.fn(), leaveMission: jest.fn() };
});

const M = '01111111-1111-4111-8111-111111111111';
const ITEM = '11111111-1111-4111-8111-111111111111';
const ITEM2 = '22222222-2222-4222-8222-222222222222';
const ME = 'MEME-2345';
const OWNER = 'RAVN-2345';
const T1 = '2026-11-20T10:00:00.000Z';
const NOW = 1_800_000_000_000;

type Departure = api.Departure;
const departure = (reason: Departure['reason'], pending: boolean): Departure => ({ mission_id: M, mission_name: 'Op Northfield', reason, departed_at: T1, pending });

const ok = <T>(value: T) => ({ ok: true as const, value });
const offline = { ok: false as const, error: { code: 'offline', message: 'No connection. Try again.' } };
const refused = { ok: false as const, error: { code: 'owner_cannot_leave', message: "The owner can't leave; delete the mission instead." } };

/** Writes a row as the sync service does: straight into the synced table's storage. */
const server = (db: AppDb, table: string, id: string, data: Record<string, unknown>) =>
  db.execute(`INSERT OR REPLACE INTO ps_data__synced_${table} (id, data) VALUES (?, ?)`, [id, JSON.stringify(data)]);
const unserver = (db: AppDb, table: string, id: string) => db.execute(`DELETE FROM ps_data__synced_${table} WHERE id = ?`, [id]);

const member = (db: AppDb, publicId: string, state: 'active' | 'departing', reason = '') =>
  server(db, 'mission_members', `r-${publicId}`, {
    mission_id: M,
    public_id: publicId,
    callsign: publicId,
    is_owner: publicId === OWNER ? 1 : 0,
    state,
    departure_reason: reason,
    joined_at: '2026-11-01T00:00:00Z',
  });

/** Op Northfield, shared by RAVEN, with one point, on a synced file with nothing queued; this phone is a member. */
async function sharedFile(state: 'active' | 'departing' = 'active', reason = ''): Promise<AppDb> {
  const db = createSqlTestDb({ synced: true });
  await server(db, 'missions', M, { name: 'Op Northfield', created_at: 1, updated_at: 1, created_by: OWNER, owner_public_id: OWNER, members_can_invite: 0 });
  await server(db, 'map_items', ITEM, { mission_id: M, kind: 'point', geometry: '{"type":"Point","coordinates":[0,0]}', name: 'HOS-1', created_at: 1, updated_at: 1 });
  await member(db, OWNER, 'active');
  await member(db, ME, state, reason);
  return db;
}

/** Sync took the mission off the phone (its member rows too). */
async function syncRemoves(db: AppDb) {
  await unserver(db, 'map_items', ITEM);
  await unserver(db, 'missions', M);
  await unserver(db, 'mission_members', `r-${OWNER}`);
  await unserver(db, 'mission_members', `r-${ME}`);
}

/** A command context on a synced test file. */
const ctxOf = (db: AppDb) => ({ ...makeTestContext(db), synced: true });

const notices = async (db: AppDb) => (await firstValueFrom(observeNotices(db))).map((n) => n.text);
const listed = async (db: AppDb) => (await firstValueFrom(observeMissionSummaries(db))).map((m) => m.id);
const has = async (db: AppDb, sql: string, params: (string | number)[] = []) => (await db.getOptional(sql, params)) !== null;

async function until(check: () => Promise<boolean> | boolean, ms = 4000) {
  const end = Date.now() + ms;
  while (!(await check())) {
    if (Date.now() > end) throw new Error('timed out');
    await new Promise((r) => setTimeout(r, 10));
  }
}

const stops: (() => void)[] = [];
const watch = (db: AppDb) => stops.push(watchDepartures(db, ME));

beforeEach(() => {
  jest.clearAllMocks();
  jest.mocked(api.myDepartures).mockResolvedValue(ok([]));
  jest.mocked(api.ackDeparture).mockResolvedValue(ok(undefined));
  jest.mocked(api.leaveMission).mockResolvedValue(ok(undefined));
});

afterEach(() => {
  stops.splice(0).forEach((stop) => stop());
});

describe('watchDepartures', () => {
  it('a departing own row: copy, notice, then ack (in that order); the original is hidden', async () => {
    const db = await sharedFile('departing', 'removed');
    const copy = await copyId('departure', ME, M);
    const atAck: boolean[] = [];
    jest.mocked(api.ackDeparture).mockImplementation(async () => {
      atAck.push(await has(db, 'SELECT 1 FROM map_items WHERE mission_id = ?', [copy]), (await notices(db)).length === 1);
      return ok(undefined);
    });

    watch(db);
    await until(() => jest.mocked(api.ackDeparture).mock.calls.length > 0);

    expect(api.ackDeparture).toHaveBeenCalledWith(M);
    expect(atAck).toEqual([true, true]);
    expect(await notices(db)).toEqual(['You were removed from Op Northfield. Your copy is kept on this phone.']);
    expect(await listed(db)).toEqual([copy]);
    expect(api.ackDeparture).toHaveBeenCalledTimes(1);
  });

  it('a crash between copy and ack repeats the ack, with no duplicate rows', async () => {
    const db = await sharedFile('departing', 'mission_deleted');
    await copyMission(db, M, { purpose: 'departure', userPublicId: ME, now: NOW });

    watch(db);
    await until(() => jest.mocked(api.ackDeparture).mock.calls.length > 0);

    const copy = await copyId('departure', ME, M);
    expect(await db.getAll('SELECT id FROM missions WHERE id = ?', [copy])).toHaveLength(1);
    expect(await db.getAll('SELECT id FROM map_items WHERE mission_id = ?', [copy])).toHaveLength(1);
    expect((await listed(db)).sort()).toEqual([copy]);
    expect(await notices(db)).toEqual(['Op Northfield was deleted by its owner. Your copy is kept on this phone.']);
  });

  it('removed, rejoined, then removed again: the copy takes what was done after rejoining', async () => {
    const db = await sharedFile('departing', 'removed');
    watch(db);
    await until(() => jest.mocked(api.ackDeparture).mock.calls.length === 1);
    const copy = await copyId('departure', ME, M);

    // Invited back: the row is active again and the mission shown; work goes on in it.
    await member(db, ME, 'active');
    await until(async () => (await listed(db)).includes(M));
    const later = Date.now() + 60_000;
    await server(db, 'map_items', ITEM2, { mission_id: M, kind: 'point', geometry: '{"type":"Point","coordinates":[2,2]}', name: 'HOS-2', created_at: later, updated_at: later });

    await member(db, ME, 'departing', 'removed');
    await until(() => jest.mocked(api.ackDeparture).mock.calls.length === 2);

    const names = await db.getAll<{ name: string }>('SELECT name FROM map_items WHERE mission_id = ? ORDER BY name', [copy]);
    expect(names.map((r) => r.name)).toEqual(['HOS-1', 'HOS-2']);
    expect(await listed(db)).toEqual([copy]);
  });

  it("a rejoined mission's old notice doesn't silence the next departure's", async () => {
    const db = await sharedFile('departing', 'removed');
    watch(db);
    await until(async () => (await notices(db)).length === 1);
    await db.execute('UPDATE sharing_notices SET dismissed_at = 1');

    await member(db, ME, 'active');
    await until(async () => (await listed(db)).includes(M));
    await member(db, ME, 'departing', 'mission_deleted');
    await until(() => jest.mocked(api.ackDeparture).mock.calls.length === 2);

    expect(await notices(db)).toEqual(['Op Northfield was deleted by its owner. Your copy is kept on this phone.']);
  });

  it('a mission that leaves sync: the recorded reason (force removed), no copy', async () => {
    const db = await sharedFile();
    watch(db);
    await until(async () => (await listed(db)).length === 1);
    jest.mocked(api.myDepartures).mockResolvedValue(ok([departure('force_removed', false)]));

    await syncRemoves(db);
    await until(async () => (await notices(db)).length > 0);

    expect(await notices(db)).toEqual(['Op Northfield was removed from this phone by its owner.']);
    expect(await listed(db)).toEqual([]);
    expect(api.ackDeparture).not.toHaveBeenCalled();
  });

  it('a mission that leaves sync with no departure known gets the fallback notice', async () => {
    const db = await sharedFile();
    watch(db);
    await until(async () => (await listed(db)).length === 1);

    await syncRemoves(db);
    await until(async () => (await notices(db)).length > 0);

    expect(await notices(db)).toEqual(['Op Northfield is no longer on this phone.']);
  });

  it("drops a departed mission's record once sync takes the mission off", async () => {
    const db = await sharedFile('departing', 'removed');
    watch(db);
    await until(() => jest.mocked(api.ackDeparture).mock.calls.length > 0);
    expect(await has(db, 'SELECT 1 FROM departed_missions WHERE mission_id = ?', [M])).toBe(true);

    await syncRemoves(db);
    await until(async () => !(await has(db, 'SELECT 1 FROM departed_missions WHERE mission_id = ?', [M])));
    // The departure's own notice, not a second one.
    expect(await notices(db)).toEqual(['You were removed from Op Northfield. Your copy is kept on this phone.']);
  });
});

describe('mission_departing in the connector', () => {
  const json = (status: number, body: unknown) => new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });

  const connectorFor = (onDeparted = jest.fn()) =>
    createConnector({
      ownsFile: () => true,
      onSubscriptionLost: jest.fn(),
      onUnavailable: jest.fn(),
      onProblems: jest.fn(),
      onLimits: jest.fn(),
      onMissionDeparting: (tx, missionId, reason) => departingInUpload(tx, missionId, ME, NOW, reason),
      onDeparted,
    });

  it('mission_departing after force remove makes no copy', async () => {
    const db = await sharedFile();
    await emptyUploadQueue(db);
    await db.execute('UPDATE map_items SET name = ?, updated_at = ? WHERE id = ?', ['HOS-1 moved', 5, ITEM]);
    globalThis.fetch = jest.fn(async () =>
      json(422, { code: 'mission_departing', detail: 'You are no longer a member.', data: { index: 0, reason: 'force_removed' } }),
    ) as unknown as typeof fetch;

    await connectorFor().uploadData(sqlTestPowerSync(db));

    const copy = await copyId('departure', ME, M);
    expect(await has(db, 'SELECT 1 FROM missions WHERE id = ?', [copy])).toBe(false);
    expect(await db.getAll('SELECT id FROM ps_crud')).toEqual([]);
    expect(await notices(db)).toEqual(['Op Northfield was removed from this phone by its owner.']);
    expect(await listed(db)).toEqual([]);
  });

  it('mission_departing copies queued edits then completes', async () => {
    const db = await sharedFile();
    await emptyUploadQueue(db);
    // Edits made offline, after another phone of this account left the mission.
    await db.execute('UPDATE map_items SET name = ?, updated_at = ? WHERE id = ?', ['HOS-1 moved', 5, ITEM]);
    await insertRows(db, 'map_items', [{ id: '22222222-2222-4222-8222-222222222222', mission_id: M, kind: 'point', geometry: '{"type":"Point","coordinates":[1,1]}', name: 'HOS-2', created_at: 6, updated_at: 6 }]);
    let uploads = 0;
    globalThis.fetch = jest.fn(async () => {
      uploads += 1;
      return json(422, { code: 'mission_departing', detail: 'You are no longer a member.', data: { index: 0, reason: 'left' } });
    }) as unknown as typeof fetch;
    const onDeparted = jest.fn();
    const connector = connectorFor(onDeparted);

    const ps = sqlTestPowerSync(db);
    await connector.uploadData(ps);
    await connector.uploadData(ps);
    expect(uploads).toBe(2);

    const copy = await copyId('departure', ME, M);
    const names = await db.getAll<{ name: string }>('SELECT name FROM map_items WHERE mission_id = ? ORDER BY name', [copy]);
    expect(names.map((r) => r.name)).toEqual(['HOS-1 moved', 'HOS-2']);
    // What's left to upload is the copy, nothing of the mission left.
    const queued = (await db.getAll<{ data: string }>('SELECT data FROM ps_crud')).map((r) => JSON.parse(r.data) as { id: string; data?: { mission_id?: string } });
    expect(queued.length).toBeGreaterThan(0);
    expect(queued.every((e) => e.id === copy || e.data?.mission_id === copy)).toBe(true);
    expect(await db.getAll('SELECT * FROM sync_problems')).toEqual([]);
    expect(await notices(db)).toEqual(['You left Op Northfield on another phone. Your copy is kept on this phone.']);
    expect(await listed(db)).toEqual([copy]);
    expect(onDeparted).toHaveBeenCalled();
  });
});

describe('checkDepartures', () => {
  it('an ended left departure on a late phone: notice You left … on another phone', async () => {
    const db = createSqlTestDb({ synced: true });
    jest.mocked(api.myDepartures).mockResolvedValue(ok([departure('left', false)]));

    await checkDepartures(db, ME);

    expect(await notices(db)).toEqual(['You left Op Northfield on another phone. Your copy is kept on this phone.']);
    expect(api.ackDeparture).not.toHaveBeenCalled();
  });

  it('force removed: <name> was removed from this phone by its owner', async () => {
    const db = createSqlTestDb({ synced: true });
    jest.mocked(api.myDepartures).mockResolvedValue(ok([departure('force_removed', false)]));
    await checkDepartures(db, ME);
    expect(await notices(db)).toEqual(['Op Northfield was removed from this phone by its owner.']);
  });

  it('a lapsed pending departure (not syncing) copies, acks and hides the original', async () => {
    const db = await sharedFile();
    jest.mocked(api.myDepartures).mockResolvedValue(ok([departure('removed', true)]));

    await checkDepartures(db, ME);

    const copy = await copyId('departure', ME, M);
    expect(api.ackDeparture).toHaveBeenCalledWith(M);
    expect(await listed(db)).toEqual([copy]);
    expect(await has(db, 'SELECT 1 FROM missions WHERE id = ?', [M])).toBe(true);
    expect(await notices(db)).toEqual(['You were removed from Op Northfield. Your copy is kept on this phone.']);
  });

  it('an ended departure whose mission is still on the phone is copied and hidden too (not acked)', async () => {
    const db = await sharedFile();
    jest.mocked(api.myDepartures).mockResolvedValue(ok([departure('removed', false)]));
    await checkDepartures(db, ME);
    expect(await listed(db)).toEqual([await copyId('departure', ME, M)]);
    expect(api.ackDeparture).not.toHaveBeenCalled();
  });

  it('rejoined mission is shown again', async () => {
    const db = await sharedFile();
    jest.mocked(api.myDepartures).mockResolvedValue(ok([departure('removed', true)]));
    await checkDepartures(db, ME);
    expect(await listed(db)).not.toContain(M);

    // Invited back: the server no longer has the departure, and the member row (synced) is active.
    jest.mocked(api.myDepartures).mockResolvedValue(ok([]));
    await checkDepartures(db, ME, { syncing: true });

    expect(await listed(db)).toContain(M);
  });

  it("a rejoin seen by a check settles the mission's old notice, so the next departure is noted", async () => {
    const db = await sharedFile('departing', 'removed');
    const stop = watchDepartures(db, ME);
    await until(async () => (await notices(db)).length === 1);
    stop();
    await db.execute('UPDATE sharing_notices SET dismissed_at = 1');

    // Rejoined while the watch wasn't running: a check sees the row active again and no departure listed.
    await member(db, ME, 'active');
    await checkDepartures(db, ME, { syncing: true });
    expect(await listed(db)).toContain(M);

    await member(db, ME, 'departing', 'removed');
    watch(db);
    await until(() => jest.mocked(api.ackDeparture).mock.calls.length === 2);
    expect(await notices(db)).toEqual(['You were removed from Op Northfield. Your copy is kept on this phone.']);
  });

  it('a lapsed phone whose departure is no longer listed stays hidden', async () => {
    const db = await sharedFile();
    jest.mocked(api.myDepartures).mockResolvedValue(ok([departure('removed', true)]));
    await checkDepartures(db, ME);
    // Past the server's 30 days: no longer listed. The member row is still the active one from before the departure.
    jest.mocked(api.myDepartures).mockResolvedValue(ok([]));
    await checkDepartures(db, ME);

    expect(await listed(db)).toEqual([await copyId('departure', ME, M)]);
  });

  it("notices don't repeat, also once dismissed", async () => {
    const db = createSqlTestDb({ synced: true });
    jest.mocked(api.myDepartures).mockResolvedValue(ok([departure('removed', false)]));
    await checkDepartures(db, ME);
    await checkDepartures(db, ME);
    expect(await notices(db)).toHaveLength(1);

    await db.execute('UPDATE sharing_notices SET dismissed_at = 1');
    await checkDepartures(db, ME);
    expect(await notices(db)).toEqual([]);
  });

  it('does nothing offline', async () => {
    const db = await sharedFile();
    jest.mocked(api.myDepartures).mockResolvedValue(offline);
    await checkDepartures(db, ME);
    expect(await listed(db)).toEqual([M]);
    expect(await notices(db)).toEqual([]);
  });
});

describe('leave', () => {
  it('leave copies before calling the API, then hides the original with no notice to show', async () => {
    const db = await sharedFile();
    const copy = await copyId('departure', ME, M);
    let copiedFirst = false;
    jest.mocked(api.leaveMission).mockImplementation(async () => {
      copiedFirst = await has(db, 'SELECT 1 FROM map_items WHERE mission_id = ?', [copy]);
      return ok(undefined);
    });

    const result = await leave(ctxOf(db), M, ME);

    expect(result).toEqual({ ok: true, value: copy });
    expect(api.leaveMission).toHaveBeenCalledWith(M);
    expect(copiedFirst).toBe(true);
    expect(await listed(db)).toEqual([copy]);
    // Its name stays.
    expect(await db.getOptional('SELECT name FROM missions WHERE id = ?', [copy])).toEqual({ name: 'Op Northfield' });
    expect(await notices(db)).toEqual([]);
    // The departure, once listed, doesn't say "on another phone".
    jest.mocked(api.myDepartures).mockResolvedValue(ok([departure('left', false)]));
    await checkDepartures(db, ME);
    expect(await notices(db)).toEqual([]);
  });

  it("a mission that can't be copied isn't left", async () => {
    const db = createSqlTestDb({ synced: true });
    const result = await leave(ctxOf(db), M, ME);
    expect(result).toMatchObject({ ok: false, error: { code: 'copy_failed' } });
    expect(api.leaveMission).not.toHaveBeenCalled();
  });

  it('offline (it may not have reached the server): the copy stays, and the error says so', async () => {
    const db = await sharedFile();
    jest.mocked(api.leaveMission).mockResolvedValue(offline);

    const result = await leave(ctxOf(db), M, ME);

    expect(result).toEqual({ ok: false, error: { code: 'offline', message: `No connection. Try again. ${COPY_KEPT}` } });
    const copy = await copyId('departure', ME, M);
    expect((await listed(db)).sort()).toEqual([M, copy].sort());
  });

  it('refused by the server: the new copy is deleted again, its upload with it', async () => {
    const db = await sharedFile();
    await emptyUploadQueue(db);
    jest.mocked(api.leaveMission).mockResolvedValue(refused);

    const result = await leave(ctxOf(db), M, ME);

    expect(result).toEqual(refused);
    const copy = await copyId('departure', ME, M);
    expect(await listed(db)).toEqual([M]);
    expect(await has(db, 'SELECT 1 FROM missions WHERE id = ?', [copy])).toBe(false);
    expect(await has(db, 'SELECT 1 FROM map_items WHERE mission_id = ?', [copy])).toBe(false);
    // Each copy row's last queued change is its delete: nothing of the copy is left to create on the server.
    const queued = (await db.getAll<{ data: string }>('SELECT data FROM ps_crud ORDER BY id')).map((r) => JSON.parse(r.data) as { op: string; id: string });
    // PowerSync keeps a never-uploaded row's PUT and queues its DELETE after it (the server makes and deletes it).
    expect(queued.map((e) => e.op)).toEqual(['PUT', 'PUT', 'DELETE', 'DELETE']);
    const last = new Map(queued.map((e) => [e.id, e.op]));
    expect(last.size).toBe(2);
    expect([...last.values()]).toEqual(['DELETE', 'DELETE']);
    expect([...last.keys()].sort()).toEqual([copy, await copyId('departure', ME, ITEM)].sort());
  });

  it('refused, with a copy there from before: the copy stays', async () => {
    const db = await sharedFile();
    const copy = await copyMission(db, M, { purpose: 'departure', userPublicId: ME, now: NOW });
    jest.mocked(api.leaveMission).mockResolvedValue(refused);

    const result = await leave(ctxOf(db), M, ME);

    expect(result).toEqual({ ok: false, error: { ...refused.error, message: `${refused.error.message} ${COPY_KEPT}` } });
    expect((await listed(db)).sort()).toEqual([M, copy].sort());
  });

  it('not_found (no longer a member, e.g. left on another phone): the copy stays as the departure copy', async () => {
    const db = await sharedFile();
    jest.mocked(api.leaveMission).mockResolvedValue({ ok: false, error: { code: 'not_found', message: 'Not found.' } });

    const result = await leave(ctxOf(db), M, ME);

    expect(result).toEqual({ ok: false, error: { code: 'not_found', message: `Not found. ${COPY_KEPT}` } });
    const copy = await copyId('departure', ME, M);
    expect(await has(db, 'SELECT 1 FROM map_items WHERE mission_id = ?', [copy])).toBe(true);
  });
});
