/**
 * @jest-environment node
 */
import { firstValueFrom } from 'rxjs';

import { deleteMission } from '@/features/missions/commands';
import { observeMissionSummaries } from '@/features/missions/repository';
import type { AppDb } from '@/lib/db/app-db';
import { insertRows } from '@/lib/db/insert-rows';
import { makeTestContext } from '@/lib/db/test-database';
import { Tables } from '@/lib/db/schema';
import { createSqlTestDb, sqlTestPowerSync } from '@/lib/db/sql-test-db';
import { createConnector } from '@/lib/sync/connector';
import { emptyUploadQueue } from '@/lib/sync/test-fixtures';

import * as api from './api';
import { copyMadeHere, copyMission } from './copy-mission';
import { checkDepartures, departingInUpload, keepOnThisDevice, leave, watchDepartures } from './departures';
import { observeMissionGone, type MissionGone } from './mission-gone';
import { addNotice, observeNotices } from './notices';

jest.mock('./api', () => {
  const actual = jest.requireActual('./api');
  return { ...actual, myDepartures: jest.fn(), ackDeparture: jest.fn(), leaveMission: jest.fn(), reachServer: jest.fn(), keepOnDevice: jest.fn() };
});

const M = '01111111-1111-4111-8111-111111111111';
const ITEM = '11111111-1111-4111-8111-111111111111';
const ITEM2 = '22222222-2222-4222-8222-222222222222';
const ME = 'MEME-2345';
const OWNER = 'RAVN-2345';
const T1 = '2026-11-20T10:00:00.000Z';
const NOW = 1_800_000_000_000;
/** Departure tokens: the server's (a removal, a deleted mission) or the leaving phone's. */
const TOKEN = '9b3f0c1e-0a51-4d7e-8f2a-5c6d7e8f9a0b';
const TOKEN2 = '2b7c9d1e-3f4a-4b5c-8d6e-7f8091a2b3c4';

type Departure = api.Departure;
const departure = (reason: Departure['reason'], pending: boolean, { token = TOKEN, keepCopy = true } = {}): Departure => ({
  mission_id: M,
  mission_name: 'Op Northfield',
  reason,
  departed_at: T1,
  pending,
  token,
  keep_copy: keepCopy,
});

/** This device's copy of Op Northfield for the departure `token` ('none made' when it made none). */
const copyOf = async (db: AppDb, token = TOKEN) => (await copyMadeHere(db, 'departure', M, token)) ?? 'none made';

const ok = <T>(value: T) => ({ ok: true as const, value });
const offline = { ok: false as const, error: { code: 'offline', message: 'No connection. Try again.' } };
const refused = { ok: false as const, error: { code: 'owner_cannot_leave', message: "The owner can't leave; delete the mission instead." } };

/** Writes a row as the sync service does: straight into the synced table's storage. */
const server = (db: AppDb, table: string, id: string, data: Record<string, unknown>) =>
  db.execute(`INSERT OR REPLACE INTO ps_data__synced_${table} (id, data) VALUES (?, ?)`, [id, JSON.stringify(data)]);
const unserver = (db: AppDb, table: string, id: string) => db.execute(`DELETE FROM ps_data__synced_${table} WHERE id = ?`, [id]);

/** A member row as sync sends it: a departing row carries its departure's token. */
const member = (db: AppDb, publicId: string, state: 'active' | 'departing', reason = '', token: string | null = state === 'departing' ? TOKEN : null) =>
  server(db, 'mission_members', `r-${publicId}`, {
    mission_id: M,
    public_id: publicId,
    callsign: publicId,
    is_owner: publicId === OWNER ? 1 : 0,
    state,
    departure_reason: reason,
    departure_token: token,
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

/** This account's file has been on the phone since before T1 (a late phone, not one the account is new to). */
const onPhoneSince = async (db: AppDb, at = Date.parse(T1) - 86_400_000) => {
  await db.execute(`INSERT OR REPLACE INTO ${Tables.accountOnPhone} (id, opened_at) VALUES ('this', ?)`, [at]);
  return db;
};
/** Every departure notice the phone keeps, shown or dismissed, by reason (a leave on another phone is kept dismissed). */
const noted = async (db: AppDb) =>
  (await db.getAll<{ reason: string; dismissed: number }>(`SELECT reason, dismissed_at IS NOT NULL AS dismissed FROM sharing_notices WHERE reason NOT LIKE 'callsign_%'`)).map(
    (r) => `${r.reason}${r.dismissed ? ' (dismissed)' : ''}`,
  );
const notices = async (db: AppDb) => (await firstValueFrom(observeNotices(db))).map((n) => n.text);
const listed = async (db: AppDb) => (await firstValueFrom(observeMissionSummaries(db))).map((m) => m.id);
const has = async (db: AppDb, sql: string, params: (string | number)[] = []) => (await db.getOptional(sql, params)) !== null;

async function until(check: () => Promise<boolean> | boolean, ms = 10_000) {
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
  jest.mocked(api.reachServer).mockResolvedValue(ok(undefined));
});

afterEach(() => {
  stops.splice(0).forEach((stop) => stop());
});

describe('watchDepartures', () => {
  it('a departing own row: copy, notice, then ack (in that order); the original is hidden', async () => {
    const db = await sharedFile('departing', 'removed');
    const atAck: boolean[] = [];
    jest.mocked(api.ackDeparture).mockImplementation(async () => {
      atAck.push(await has(db, 'SELECT 1 FROM map_items WHERE mission_id = ?', [await copyOf(db)]), (await notices(db)).length === 1);
      return ok(undefined);
    });

    watch(db);
    // Until the ack has looked (its two reads), not just been called.
    await until(() => atAck.length > 0);

    expect(api.ackDeparture).toHaveBeenCalledWith(M);
    expect(atAck).toEqual([true, true]);
    const copy = await copyOf(db);
    expect(await notices(db)).toEqual(['You were removed from Op Northfield. Your copy is kept on this device.']);
    expect(await listed(db)).toEqual([copy]);
    expect(api.ackDeparture).toHaveBeenCalledTimes(1);
    // Kept for the map left open on the mission, which offers the copy.
    expect(await db.getOptional('SELECT copy_id FROM departed_missions WHERE mission_id = ?', [M])).toEqual({ copy_id: copy });
  });

  it('a crash between copy and ack repeats the ack, with no duplicate rows', async () => {
    const db = await sharedFile('departing', 'mission_deleted');
    await copyMission(db, M, { purpose: 'departure', token: TOKEN, userPublicId: ME, now: NOW });

    watch(db);
    await until(() => jest.mocked(api.ackDeparture).mock.calls.length > 0);

    const copy = await copyOf(db);
    expect(await db.getAll('SELECT id FROM missions WHERE id = ?', [copy])).toHaveLength(1);
    expect(await db.getAll('SELECT id FROM map_items WHERE mission_id = ?', [copy])).toHaveLength(1);
    expect((await listed(db)).sort()).toEqual([copy]);
    expect(await notices(db)).toEqual(['Op Northfield was deleted by its owner. Your copy is kept on this device.']);
  });

  it('two departures of the same mission (removed, rejoined, removed again) make two different copies', async () => {
    const db = await sharedFile('departing', 'removed');
    watch(db);
    await until(() => jest.mocked(api.ackDeparture).mock.calls.length === 1);
    const first = await copyOf(db);

    // Invited back: the row is active again and the mission shown; work goes on in it.
    await member(db, ME, 'active');
    await until(async () => (await listed(db)).includes(M));
    const later = Date.now() + 60_000;
    await server(db, 'map_items', ITEM2, { mission_id: M, kind: 'point', geometry: '{"type":"Point","coordinates":[2,2]}', name: 'HOS-2', created_at: later, updated_at: later });

    await member(db, ME, 'departing', 'removed', TOKEN2);
    await until(() => jest.mocked(api.ackDeparture).mock.calls.length === 2);

    const second = await copyOf(db, TOKEN2);
    expect(second).not.toBe(first);
    const names = async (copy: string) => (await db.getAll<{ name: string }>('SELECT name FROM map_items WHERE mission_id = ? ORDER BY name', [copy])).map((r) => r.name);
    expect(await names(first)).toEqual(['HOS-1']);
    expect(await names(second)).toEqual(['HOS-1', 'HOS-2']);
    expect((await listed(db)).sort()).toEqual([first, second].sort());
  });

  it('a second departure straight after the first (its active row never seen) is handled too, with its own copy', async () => {
    const db = await sharedFile('departing', 'removed');
    watch(db);
    await until(() => jest.mocked(api.ackDeparture).mock.calls.length === 1);

    // Offline while rejoined and removed again: the row goes from one departure to the next.
    await member(db, ME, 'departing', 'removed', TOKEN2);
    await until(() => jest.mocked(api.ackDeparture).mock.calls.length === 2);

    expect(await has(db, 'SELECT 1 FROM map_items WHERE mission_id = ?', [await copyOf(db, TOKEN2)])).toBe(true);
    expect(await has(db, 'SELECT 1 FROM map_items WHERE mission_id = ?', [await copyOf(db, TOKEN)])).toBe(true);
  });

  it("a copy deleted after the first departure doesn't block the second's", async () => {
    const db = await sharedFile('departing', 'removed');
    watch(db);
    await until(() => jest.mocked(api.ackDeparture).mock.calls.length === 1);
    const first = await copyOf(db);
    expect(await deleteMission(ctxOf(db), first)).toEqual({ ok: true, value: undefined });

    await member(db, ME, 'active');
    await until(async () => (await listed(db)).includes(M));
    await member(db, ME, 'departing', 'removed', TOKEN2);
    await until(() => jest.mocked(api.ackDeparture).mock.calls.length === 2);

    const second = await copyOf(db, TOKEN2);
    expect(await has(db, 'SELECT 1 FROM missions WHERE id = ?', [first])).toBe(false);
    expect(await has(db, 'SELECT 1 FROM map_items WHERE mission_id = ?', [second])).toBe(true);
    expect(await listed(db)).toEqual([second]);
  });

  it('a departing row without its token yet: handled from the departures list, with its token', async () => {
    const db = await sharedFile('departing', 'removed');
    await member(db, ME, 'departing', 'removed', null);
    jest.mocked(api.myDepartures).mockResolvedValue(ok([departure('removed', true, { token: TOKEN2 })]));

    watch(db);
    await until(() => jest.mocked(api.ackDeparture).mock.calls.length > 0);

    expect(await listed(db)).toEqual([await copyOf(db, TOKEN2)]);
  });

  it("a rejoined mission's old notice doesn't silence the next departure's", async () => {
    const db = await sharedFile('departing', 'removed');
    watch(db);
    await until(async () => (await notices(db)).length === 1);
    await db.execute('UPDATE sharing_notices SET dismissed_at = 1');

    await member(db, ME, 'active');
    await until(async () => (await listed(db)).includes(M));
    await member(db, ME, 'departing', 'mission_deleted', TOKEN2);
    await until(() => jest.mocked(api.ackDeparture).mock.calls.length === 2);

    expect(await notices(db)).toEqual(['Op Northfield was deleted by its owner. Your copy is kept on this device.']);
  });

  it('a mission that leaves sync: the recorded reason (force removed), no copy', async () => {
    const db = await sharedFile();
    watch(db);
    await until(async () => (await listed(db)).length === 1);
    jest.mocked(api.myDepartures).mockResolvedValue(ok([departure('force_removed', false)]));

    await syncRemoves(db);
    await until(async () => (await notices(db)).length > 0);

    expect(await notices(db)).toEqual(['Op Northfield was removed from this device by its owner.']);
    expect(await listed(db)).toEqual([]);
    expect(api.ackDeparture).not.toHaveBeenCalled();
  });

  it("left with a copy on the account's other device, and sync takes the mission off first: no notice, and no copy to open here (the other device's is its own)", async () => {
    const db = await sharedFile();
    watch(db);
    await until(async () => (await listed(db)).length === 1);
    jest.mocked(api.myDepartures).mockResolvedValue(ok([departure('left', false)]));
    const gone: (MissionGone | null)[] = [];
    const sub = observeMissionGone(db, M).subscribe((g) => gone.push(g));

    await syncRemoves(db);
    await until(async () => (await noted(db)).length > 0);
    // A leave on another phone tells nothing on Missions: the person did it.
    expect(await notices(db)).toEqual([]);
    expect(await noted(db)).toEqual(['left (dismissed)']);
    // The other device's copy is personal there, under its own ids: nothing to open (or wait for) here.
    await until(() => gone.at(-1) != null);
    expect(gone.at(-1)).toEqual({ reason: 'left', name: 'Op Northfield', copyId: null });
    expect(await db.getOptional('SELECT 1 FROM copy_ids')).toBeNull();
    sub.unsubscribe();
  });

  it("left with a copy on the account's other device, its departing row seen while the mission is still here: no copy here, hidden", async () => {
    const db = await sharedFile();
    watch(db);
    await until(async () => (await listed(db)).length === 1);

    await member(db, ME, 'departing', 'left', TOKEN2);
    await until(async () => (await listed(db)).length === 0);

    expect(await copyOf(db, TOKEN2)).toBe('none made');
    expect(await notices(db)).toEqual([]);
    expect(await noted(db)).toEqual(['left (dismissed)']);
    expect(api.ackDeparture).toHaveBeenCalledWith(M);
  });

  it('a mission that leaves sync with no departure known gets the fallback notice', async () => {
    const db = await sharedFile();
    watch(db);
    await until(async () => (await listed(db)).length === 1);

    await syncRemoves(db);
    await until(async () => (await notices(db)).length > 0);

    expect(await notices(db)).toEqual(['Op Northfield is no longer on this device.']);
  });

  it("drops a departed mission's record once sync takes the mission off", async () => {
    const db = await sharedFile('departing', 'removed');
    watch(db);
    await until(() => jest.mocked(api.ackDeparture).mock.calls.length > 0);
    expect(await has(db, 'SELECT 1 FROM departed_missions WHERE mission_id = ?', [M])).toBe(true);

    await syncRemoves(db);
    await until(async () => !(await has(db, 'SELECT 1 FROM departed_missions WHERE mission_id = ?', [M])));
    // The departure's own notice, not a second one.
    expect(await notices(db)).toEqual(['You were removed from Op Northfield. Your copy is kept on this device.']);
  });

  it("forgets a deleted copy's recorded ids in the same cleanup that drops the departed record", async () => {
    const db = await sharedFile('departing', 'removed');
    watch(db);
    await until(() => jest.mocked(api.ackDeparture).mock.calls.length > 0);
    const copy = await copyOf(db);
    expect(await has(db, 'SELECT 1 FROM copy_ids WHERE copy_id = ?', [copy])).toBe(true);

    expect(await deleteMission(ctxOf(db), copy)).toEqual({ ok: true, value: undefined });
    await syncRemoves(db);
    await until(async () => !(await has(db, 'SELECT 1 FROM departed_missions WHERE mission_id = ?', [M])));
    await until(async () => !(await has(db, 'SELECT 1 FROM copy_ids')));
  });
});

describe('a mission taken off the server (its departure stays listed and its row syncs for 30 days)', () => {
  const OWNER_NOT_COVERED = "Op Northfield is no longer in the cloud because you're not subscribed. This device kept its own copy, as does any other device you're signed in on. See plans to sync again.";

  /** Op Northfield, this account's own (sync only), taken off the server: the owner's row departing for `reason`. */
  async function ownFile(reason: 'not_covered' | 'kept_on_device'): Promise<AppDb> {
    const db = createSqlTestDb({ synced: true });
    await server(db, 'missions', M, { name: 'Op Northfield', created_at: 1, updated_at: 1, created_by: ME, owner_public_id: ME, members_can_invite: 0, sync_only: 1 });
    await server(db, 'map_items', ITEM, { mission_id: M, kind: 'point', geometry: '{"type":"Point","coordinates":[0,0]}', name: 'HOS-1', created_at: 1, updated_at: 1 });
    await server(db, 'mission_members', `r-${ME}`, {
      mission_id: M,
      public_id: ME,
      callsign: ME,
      is_owner: 1,
      state: 'departing',
      departure_reason: reason,
      departure_token: TOKEN,
      joined_at: '2026-11-01T00:00:00Z',
    });
    jest.mocked(api.myDepartures).mockResolvedValue(ok([departure(reason, true)]));
    return db;
  }

  /** Starts a watch on a fresh app start, and waits for its first pass over the rows (its last step drops a stale record). */
  async function restartWatch(db: AppDb) {
    await db.execute(`INSERT INTO ${Tables.departedMissions} (id, mission_id, departed_at, created_at) VALUES ('stale', 'gone', '', 0)`);
    watch(db);
    await until(async () => !(await has(db, `SELECT 1 FROM ${Tables.departedMissions} WHERE id = 'stale'`)));
  }

  it('copies a not_covered departure as the owner and hides the original', async () => {
    const db = await ownFile('not_covered');
    watch(db);
    await until(() => jest.mocked(api.ackDeparture).mock.calls.length > 0);

    const copy = await copyOf(db);
    expect(await has(db, 'SELECT 1 FROM map_items WHERE mission_id = ?', [copy])).toBe(true);
    expect(await listed(db)).toEqual([copy]);
    expect(await notices(db)).toEqual([OWNER_NOT_COVERED]);
  });

  it('a check of departures (no watch) tells the owner apart too', async () => {
    const db = await ownFile('not_covered');
    await checkDepartures(db, ME);
    expect(await listed(db)).toEqual([await copyOf(db)]);
    expect(await notices(db)).toEqual([OWNER_NOT_COVERED]);
  });

  it("a member's not_covered departure: its host no longer shares it, the copy kept here", async () => {
    const db = await sharedFile('departing', 'not_covered');
    jest.mocked(api.myDepartures).mockResolvedValue(ok([departure('not_covered', true)]));
    watch(db);
    await until(() => jest.mocked(api.ackDeparture).mock.calls.length > 0);

    expect(await listed(db)).toEqual([await copyOf(db)]);
    expect(await notices(db)).toEqual(['Op Northfield is no longer shared by its host. Your copy is kept on this device.']);
  });

  it('kept_on_device: this device kept its own copy', async () => {
    const db = await ownFile('kept_on_device');
    watch(db);
    await until(() => jest.mocked(api.ackDeparture).mock.calls.length > 0);

    expect(await listed(db)).toEqual([await copyOf(db)]);
    expect(await notices(db)).toEqual(['Op Northfield is no longer synced. This device kept its own copy.']);
  });

  it('noted once, across checks and app restarts, and a dismissed notice stays dismissed', async () => {
    const db = await ownFile('not_covered');
    const stop = watchDepartures(db, ME);
    await until(() => jest.mocked(api.ackDeparture).mock.calls.length === 1);
    stop();

    await checkDepartures(db, ME, { syncing: true });
    await checkDepartures(db, ME, { syncing: true });
    await restartWatch(db);
    expect(await noted(db)).toEqual(['not_covered']);

    await db.execute('UPDATE sharing_notices SET dismissed_at = 1');
    stops.splice(0).forEach((s) => s());
    await restartWatch(db);
    await checkDepartures(db, ME, { syncing: true });
    expect(await notices(db)).toEqual([]);
    expect(await noted(db)).toEqual(['not_covered (dismissed)']);
    expect(api.ackDeparture).toHaveBeenCalledTimes(1);
  });

  it('a copy the user deleted is not made again, and the original stays hidden', async () => {
    const db = await ownFile('not_covered');
    const stop = watchDepartures(db, ME);
    await until(() => jest.mocked(api.ackDeparture).mock.calls.length === 1);
    stop();
    const copy = await copyOf(db);
    expect(await deleteMission(ctxOf(db), copy)).toEqual({ ok: true, value: undefined });

    await checkDepartures(db, ME, { syncing: true });
    await restartWatch(db);
    await checkDepartures(db, ME);

    expect(await has(db, 'SELECT 1 FROM missions WHERE id = ?', [copy])).toBe(false);
    expect(await listed(db)).toEqual([]);
    expect(await noted(db)).toEqual(['not_covered']);
  });

  it('first handled by a check, then by the watch after a restart: still one copy and one notice', async () => {
    const db = await sharedFile('departing', 'not_covered');
    jest.mocked(api.myDepartures).mockResolvedValue(ok([departure('not_covered', true)]));
    await checkDepartures(db, ME, { syncing: true });
    await restartWatch(db);

    expect(await listed(db)).toEqual([await copyOf(db)]);
    expect(await noted(db)).toEqual(['not_covered_member']);
  });
});

describe('Keep on this device only, tapped on this device', () => {
  /** Op Northfield, this account's own and only synced (sync only), its owner row as sync last sent it. */
  async function syncedOwn(state: 'active' | 'departing'): Promise<AppDb> {
    const db = createSqlTestDb({ synced: true });
    await server(db, 'missions', M, { name: 'Op Northfield', created_at: 1, updated_at: 1, created_by: ME, owner_public_id: ME, members_can_invite: 0, sync_only: 1 });
    await server(db, 'map_items', ITEM, { mission_id: M, kind: 'point', geometry: '{"type":"Point","coordinates":[0,0]}', name: 'HOS-1', created_at: 1, updated_at: 1 });
    await ownRow(db, state);
    return db;
  }
  const ownRow = (db: AppDb, state: 'active' | 'departing') =>
    server(db, 'mission_members', `r-${ME}`, {
      mission_id: M,
      public_id: ME,
      callsign: ME,
      is_owner: 1,
      state,
      departure_reason: state === 'departing' ? 'kept_on_device' : '',
      departure_token: state === 'departing' ? TOKEN : null,
      joined_at: '2026-11-01T00:00:00Z',
    });

  it('copies it here at once, with no notice: the user just did it', async () => {
    const db = await syncedOwn('active');
    jest.mocked(api.keepOnDevice).mockResolvedValue(ok(null));
    jest.mocked(api.myDepartures).mockResolvedValue(ok([departure('kept_on_device', true)]));

    expect(await keepOnThisDevice(db, M, ME)).toEqual(ok(null));

    expect(api.keepOnDevice).toHaveBeenCalledWith(M);
    expect(await listed(db)).toEqual([await copyOf(db)]);
    expect(await notices(db)).toEqual([]);
    expect(await noted(db)).toEqual(['kept_on_device (dismissed)']);
  });

  it('the check of departures failed (offline): the departing row, once synced, brings no notice either', async () => {
    const db = await syncedOwn('active');
    jest.mocked(api.keepOnDevice).mockResolvedValue(ok(null));
    jest.mocked(api.myDepartures).mockResolvedValue(offline);
    expect(await keepOnThisDevice(db, M, ME)).toEqual(ok(null));
    // Not copied yet: the mission is there as before.
    expect(await listed(db)).toEqual([M]);

    watch(db);
    await ownRow(db, 'departing');
    await until(() => jest.mocked(api.ackDeparture).mock.calls.length > 0);

    expect(await listed(db)).toEqual([await copyOf(db)]);
    expect(await notices(db)).toEqual([]);
    // A later check, with the departure's time: still the one dismissed notice.
    jest.mocked(api.myDepartures).mockResolvedValue(ok([departure('kept_on_device', true)]));
    await checkDepartures(db, ME, { syncing: true });
    expect(await notices(db)).toEqual([]);
    expect(await noted(db)).toEqual(['kept_on_device (dismissed)']);
  });

  it('refused: nothing changes here, and the refusal is passed on', async () => {
    const db = await syncedOwn('active');
    const refusal = { ok: false as const, error: { code: 'mission_shared', message: 'This mission has been shared. Delete it instead.' } };
    jest.mocked(api.keepOnDevice).mockResolvedValue(refusal);

    expect(await keepOnThisDevice(db, M, ME)).toEqual(refusal);
    expect(await noted(db)).toEqual([]);
    expect(api.myDepartures).not.toHaveBeenCalled();
    expect(await listed(db)).toEqual([M]);
  });
});

describe('mission_departing in the connector', () => {
  const json = (status: number, body: unknown) => new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });

  const connectorFor = (onDeparted = jest.fn()) =>
    createConnector({
      ownsFile: () => true,
      onUnavailable: jest.fn(),
      onProblems: jest.fn(),
      onLimits: jest.fn(),
      onMissionDeparting: (tx, missionId, departing) => departingInUpload(tx, missionId, ME, NOW, departing),
      onDeparted,
    });

  it('mission_departing after force remove makes no copy', async () => {
    const db = await sharedFile();
    await emptyUploadQueue(db);
    await db.execute('UPDATE map_items SET name = ?, updated_at = ? WHERE id = ?', ['HOS-1 moved', 5, ITEM]);
    globalThis.fetch = jest.fn(async () =>
      json(422, { code: 'mission_departing', detail: 'You are no longer a member.', data: { index: 0, reason: 'force_removed', token: TOKEN, keep_copy: true } }),
    ) as unknown as typeof fetch;

    await connectorFor().uploadData(sqlTestPowerSync(db));

    const copy = await copyOf(db);
    expect(await has(db, 'SELECT 1 FROM missions WHERE id = ?', [copy])).toBe(false);
    expect(await db.getAll('SELECT id FROM ps_crud')).toEqual([]);
    expect(await notices(db)).toEqual(['Op Northfield was removed from this device by its owner.']);
    expect(await listed(db)).toEqual([]);
    expect(await db.getOptional('SELECT copy_id FROM departed_missions WHERE mission_id = ?', [M])).toEqual({ copy_id: null });
  });

  it('mission_departing without a token keeps the upload queued: no copy is made up, nothing is dropped', async () => {
    const db = await sharedFile();
    await emptyUploadQueue(db);
    await db.execute('UPDATE map_items SET name = ?, updated_at = ? WHERE id = ?', ['HOS-1 moved', 5, ITEM]);
    globalThis.fetch = jest.fn(async () =>
      json(422, { code: 'mission_departing', detail: 'You are no longer a member.', data: { index: 0, reason: 'removed', keep_copy: true } }),
    ) as unknown as typeof fetch;

    await expect(connectorFor().uploadData(sqlTestPowerSync(db))).rejects.toThrow();

    expect((await db.getAll('SELECT id FROM ps_crud')).length).toBe(1);
    expect(await db.getAll('SELECT id FROM missions WHERE created_by = ?', [ME])).toEqual([]);
    expect(await notices(db)).toEqual([]);
    expect(await listed(db)).toEqual([M]);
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
      return json(422, { code: 'mission_departing', detail: 'You are no longer a member.', data: { index: 0, reason: 'left', token: TOKEN, keep_copy: true } });
    }) as unknown as typeof fetch;
    const onDeparted = jest.fn();
    const connector = connectorFor(onDeparted);

    const ps = sqlTestPowerSync(db);
    await connector.uploadData(ps);
    await connector.uploadData(ps);
    expect(uploads).toBe(2);

    const copy = await copyOf(db);
    const names = await db.getAll<{ name: string }>('SELECT name FROM map_items WHERE mission_id = ? ORDER BY name', [copy]);
    expect(names.map((r) => r.name)).toEqual(['HOS-1 moved', 'HOS-2']);
    // Nothing of the mission is left to upload, and the copy is personal: on this phone only.
    expect(await db.getAll('SELECT data FROM ps_crud')).toEqual([]);
    expect(await db.getAll('SELECT id FROM local_missions WHERE id = ?', [copy])).toEqual([{ id: copy }]);
    expect(await db.getAll('SELECT * FROM sync_problems')).toEqual([]);
    expect(await notices(db)).toEqual([]);
    expect(await noted(db)).toEqual(['left (dismissed)']);
    expect(await listed(db)).toEqual([copy]);
    expect(onDeparted).toHaveBeenCalled();
  });

  describe('a mission taken off the server, its departure handled here first', () => {
    const MEMBER_NOT_COVERED = 'Op Northfield is no longer shared by its host. Your copy is kept on this device.';
    const departing = () =>
      (globalThis.fetch = jest.fn(async () =>
        json(422, { code: 'mission_departing', detail: 'You are no longer a member.', data: { index: 0, reason: 'not_covered', token: TOKEN, keep_copy: true } }),
      ) as unknown as typeof fetch);

    /** Handled by a check (copied, noted with its time, the original hidden), then an edit to the original queued. */
    async function handledThenEdited(deleteCopy: boolean, { unrecorded = false }: { unrecorded?: boolean } = {}): Promise<AppDb> {
      const db = await sharedFile('departing', 'not_covered');
      jest.mocked(api.myDepartures).mockResolvedValue(ok([departure('not_covered', true)]));
      await checkDepartures(db, ME, { syncing: true });
      if (deleteCopy) expect(await deleteMission(ctxOf(db), await copyOf(db))).toEqual({ ok: true, value: undefined });
      // A copy made before copies were recorded (an install from before per-device ids): departed_missions names it, copy_ids doesn't.
      if (unrecorded) await db.execute('DELETE FROM copy_ids');
      await emptyUploadQueue(db);
      await db.execute('UPDATE map_items SET name = ?, updated_at = ? WHERE id = ?', ['HOS-1 moved', 5, ITEM]);
      departing();
      await connectorFor().uploadData(sqlTestPowerSync(db));
      expect(await db.getAll('SELECT id FROM ps_crud')).toEqual([]);
      return db;
    }

    it('a copy the user deleted is not made again, and no second notice', async () => {
      const db = await handledThenEdited(true);
      expect(await has(db, 'SELECT 1 FROM missions WHERE id = ?', [await copyOf(db)])).toBe(false);
      expect(await listed(db)).toEqual([]);
      expect(await notices(db)).toEqual([MEMBER_NOT_COVERED]);
    });

    it('a copy this device never recorded for the token gets nothing, and no second copy is made', async () => {
      const db = await handledThenEdited(false, { unrecorded: true });
      const { copy_id: copy } = (await db.getOptional<{ copy_id: string }>('SELECT copy_id FROM departed_missions WHERE mission_id = ?', [M]))!;
      expect(await listed(db)).toEqual([copy]);
      expect(await db.getAll<{ name: string }>('SELECT name FROM map_items WHERE mission_id = ?', [copy])).toEqual([{ name: 'HOS-1' }]);
      expect(await db.getOptional('SELECT 1 FROM copy_ids')).toBeNull();
      expect(await notices(db)).toEqual([MEMBER_NOT_COVERED]);
    });

    it('a copy still here takes the queued edits, and no second notice', async () => {
      const db = await handledThenEdited(false);
      const copy = await copyOf(db);
      const names = await db.getAll<{ name: string }>('SELECT name FROM map_items WHERE mission_id = ?', [copy]);
      expect(names.map((r) => r.name)).toEqual(['HOS-1 moved']);
      expect(await listed(db)).toEqual([copy]);
      expect(await notices(db)).toEqual([MEMBER_NOT_COVERED]);
    });
  });

  it('left on another device without a copy: no copy, the queued edits dropped with the mission, and no notice shown', async () => {
    const db = await sharedFile();
    await emptyUploadQueue(db);
    await db.execute('UPDATE map_items SET name = ?, updated_at = ? WHERE id = ?', ['HOS-1 moved', 5, ITEM]);
    globalThis.fetch = jest.fn(async () =>
      json(422, { code: 'mission_departing', detail: 'You are no longer a member.', data: { index: 0, reason: 'left', token: TOKEN, keep_copy: false } }),
    ) as unknown as typeof fetch;

    await connectorFor().uploadData(sqlTestPowerSync(db));

    expect(await has(db, 'SELECT 1 FROM missions WHERE id = ?', [await copyOf(db)])).toBe(false);
    expect(await db.getAll('SELECT id FROM missions WHERE created_by = ?', [ME])).toEqual([]);
    expect(await db.getAll('SELECT id FROM ps_crud')).toEqual([]);
    expect(await notices(db)).toEqual([]);
    expect(await noted(db)).toEqual(['left_no_copy (dismissed)']);
    expect(await listed(db)).toEqual([]);
  });
});

describe('checkDepartures', () => {
  it('an ended left departure on a late device: kept dismissed (the person left, on another device)', async () => {
    const db = await onPhoneSince(createSqlTestDb({ synced: true }));
    jest.mocked(api.myDepartures).mockResolvedValue(ok([departure('left', false)]));

    await checkDepartures(db, ME);

    expect(await notices(db)).toEqual([]);
    expect(await noted(db)).toEqual(['left (dismissed)']);
    expect(api.ackDeparture).not.toHaveBeenCalled();
  });

  it('left on another device without a copy, mission still here: no copy, hidden, no notice shown', async () => {
    const db = await sharedFile();
    jest.mocked(api.myDepartures).mockResolvedValue(ok([departure('left', false, { keepCopy: false })]));

    await checkDepartures(db, ME);

    expect(await has(db, 'SELECT 1 FROM missions WHERE id = ?', [await copyOf(db)])).toBe(false);
    expect(await listed(db)).toEqual([]);
    expect(await notices(db)).toEqual([]);
    expect(await noted(db)).toEqual(['left_no_copy (dismissed)']);
  });

  it("left on another device with a copy, mission still here: no copy here (the copy is the leaving device's, synced with a subscription), hidden, no notice shown", async () => {
    const db = await sharedFile();
    jest.mocked(api.myDepartures).mockResolvedValue(ok([departure('left', false, { token: TOKEN2 })]));
    await checkDepartures(db, ME);
    expect(await copyOf(db, TOKEN2)).toBe('none made');
    expect(await listed(db)).toEqual([]);
    expect(await notices(db)).toEqual([]);
    expect(await noted(db)).toEqual(['left (dismissed)']);
  });

  it("this device's own leave (its pending token), heard of as a departure: its copy is the one kept", async () => {
    const db = await sharedFile();
    jest.mocked(api.leaveMission).mockResolvedValue({ ok: false, error: { code: 'not_found', message: 'Not found.' } });
    await leave(db, M, ME, { keepCopy: true });
    const token = jest.mocked(api.leaveMission).mock.calls.at(-1)![1];
    const copy = await copyOf(db, token);
    jest.mocked(api.myDepartures).mockResolvedValue(ok([departure('left', false, { token })]));

    await checkDepartures(db, ME);

    expect(await listed(db)).toEqual([copy]);
    expect(await db.getAll('SELECT id FROM missions WHERE id != ?', [M])).toEqual([{ id: copy }]);
  });

  it('a departure from before the account was on this device makes no notice (this device never had the mission)', async () => {
    const db = createSqlTestDb({ synced: true });
    jest.mocked(api.myDepartures).mockResolvedValue(ok([departure('mission_deleted', false), departure('force_removed', false)]));
    await checkDepartures(db, ME);
    expect(await notices(db)).toEqual([]);
  });

  it('a late device that no longer has the mission says why, without claiming a copy it never made', async () => {
    const db = await onPhoneSince(createSqlTestDb({ synced: true }));
    jest.mocked(api.myDepartures).mockResolvedValue(ok([departure('mission_deleted', false)]));
    await checkDepartures(db, ME);
    expect(await notices(db)).toEqual(['Op Northfield was deleted by its owner.']);
  });

  it('removed, on a late device that no longer has the mission: no copy claimed', async () => {
    const db = await onPhoneSince(createSqlTestDb({ synced: true }));
    jest.mocked(api.myDepartures).mockResolvedValue(ok([departure('removed', false)]));
    await checkDepartures(db, ME);
    expect(await notices(db)).toEqual(['You were removed from Op Northfield.']);
  });

  it('force removed: <name> was removed from this device by its owner', async () => {
    const db = await onPhoneSince(createSqlTestDb({ synced: true }));
    jest.mocked(api.myDepartures).mockResolvedValue(ok([departure('force_removed', false)]));
    await checkDepartures(db, ME);
    expect(await notices(db)).toEqual(['Op Northfield was removed from this device by its owner.']);
  });

  it('a lapsed pending departure (not syncing) copies, acks and hides the original', async () => {
    const db = await sharedFile();
    jest.mocked(api.myDepartures).mockResolvedValue(ok([departure('removed', true)]));

    await checkDepartures(db, ME);

    const copy = await copyOf(db);
    expect(api.ackDeparture).toHaveBeenCalledWith(M);
    expect(await listed(db)).toEqual([copy]);
    expect(await has(db, 'SELECT 1 FROM missions WHERE id = ?', [M])).toBe(true);
    expect(await notices(db)).toEqual(['You were removed from Op Northfield. Your copy is kept on this device.']);
  });

  it('an ended departure whose mission is still on the device is copied and hidden too (not acked)', async () => {
    const db = await sharedFile();
    jest.mocked(api.myDepartures).mockResolvedValue(ok([departure('removed', false)]));
    await checkDepartures(db, ME);
    expect(await listed(db)).toEqual([await copyOf(db)]);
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

  it('a callsign notice is no sign of a rejoin: the mission keeps its pending leave', async () => {
    const db = await sharedFile();
    await addNotice(db, { missionId: M, missionName: 'Op Northfield', reason: 'callsign_numbered', departedAt: '', now: 1, callsign: 'HAWK 2', otherCallsign: 'HAWK' });
    await db.execute('INSERT INTO pending_leaves (id, mission_id, token, created_at) VALUES (?, ?, ?, ?)', [M, M, TOKEN, 1]);
    jest.mocked(api.myDepartures).mockResolvedValue(ok([]));

    await checkDepartures(db, ME, { syncing: true });

    expect(await db.getAll('SELECT mission_id FROM pending_leaves')).toEqual([{ mission_id: M }]);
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

    await member(db, ME, 'departing', 'removed', TOKEN2);
    watch(db);
    await until(() => jest.mocked(api.ackDeparture).mock.calls.length === 2);
    expect(await notices(db)).toEqual(['You were removed from Op Northfield. Your copy is kept on this device.']);
  });

  it('a lapsed device whose departure is no longer listed stays hidden', async () => {
    const db = await sharedFile();
    jest.mocked(api.myDepartures).mockResolvedValue(ok([departure('removed', true)]));
    await checkDepartures(db, ME);
    // Past the server's 30 days: no longer listed. The member row is still the active one from before the departure.
    jest.mocked(api.myDepartures).mockResolvedValue(ok([]));
    await checkDepartures(db, ME);

    expect(await listed(db)).toEqual([await copyOf(db)]);
  });

  it("notices don't repeat, also once dismissed", async () => {
    const db = await onPhoneSince(createSqlTestDb({ synced: true }));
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
  /** The token the last leave sent. */
  const sentToken = () => jest.mocked(api.leaveMission).mock.calls.at(-1)![1];
  const mine = (db: AppDb) => db.getAll<{ id: string }>('SELECT id FROM missions WHERE created_by = ?', [ME]);

  it('keeping a copy: copies with a fresh token before calling the API, then hides the original with no notice to show', async () => {
    const db = await sharedFile();
    let copiedFirst = false;
    jest.mocked(api.leaveMission).mockImplementation(async (_m, token) => {
      copiedFirst = await has(db, 'SELECT 1 FROM map_items WHERE mission_id = ?', [await copyOf(db, token)]);
      return ok(undefined);
    });

    const result = await leave(db, M, ME, { keepCopy: true });

    const token = sentToken();
    expect(token).toMatch(/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/);
    const copy = await copyOf(db, token);
    expect(result).toEqual({ ok: true, value: copy });
    expect(api.reachServer).toHaveBeenCalled();
    expect(api.leaveMission).toHaveBeenCalledWith(M, token, true);
    expect(copiedFirst).toBe(true);
    expect(await listed(db)).toEqual([copy]);
    // Its name stays.
    expect(await db.getOptional('SELECT name FROM missions WHERE id = ?', [copy])).toEqual({ name: 'Op Northfield' });
    expect(await notices(db)).toEqual([]);
    // The departure, once listed, doesn't say "on another phone", and makes no second copy.
    jest.mocked(api.myDepartures).mockResolvedValue(ok([departure('left', false, { token })]));
    await checkDepartures(db, ME);
    expect(await notices(db)).toEqual([]);
    expect(await mine(db)).toEqual([{ id: copy }]);
  });

  it('without a copy: no copy, just leaves; the mission goes from the list', async () => {
    const db = await sharedFile();

    const result = await leave(db, M, ME, { keepCopy: false });

    expect(result).toEqual({ ok: true, value: null });
    const token = sentToken();
    expect(api.leaveMission).toHaveBeenCalledWith(M, token, false);
    expect(await mine(db)).toEqual([]);
    expect(await listed(db)).toEqual([]);
    expect(await notices(db)).toEqual([]);
    jest.mocked(api.myDepartures).mockResolvedValue(ok([departure('left', false, { token, keepCopy: false })]));
    await checkDepartures(db, ME);
    expect(await notices(db)).toEqual([]);
    expect(await mine(db)).toEqual([]);
  });

  it('a leave without a copy tried again sends the same token (it may be what the server recorded)', async () => {
    const db = await sharedFile();
    jest.mocked(api.leaveMission).mockResolvedValueOnce(refused);
    await leave(db, M, ME, { keepCopy: false });
    await leave(db, M, ME, { keepCopy: false });
    const [first, second] = jest.mocked(api.leaveMission).mock.calls.map((c) => c[1]);
    expect(second).toBe(first);
  });

  it("offline: says so, makes no copy and doesn't try to leave", async () => {
    const db = await sharedFile();
    jest.mocked(api.reachServer).mockResolvedValue(offline);

    const result = await leave(db, M, ME, { keepCopy: true });

    expect(result).toEqual({
      ok: false,
      error: { code: 'offline', message: "Couldn't reach the server, so leaving Op Northfield was unsuccessful. Make sure you're online, then try again." },
    });
    expect(api.leaveMission).not.toHaveBeenCalled();
    expect(await mine(db)).toEqual([]);
    expect(await listed(db)).toEqual([M]);
  });

  it('signed out: says so, makes no copy', async () => {
    const db = await sharedFile();

    const result = await leave(db, M, null, { keepCopy: true });

    expect(result).toEqual({ ok: false, error: { code: 'signed_out', message: "You're signed out, so you're still in Op Northfield. Sign in, then tap Leave again." } });
    expect(api.reachServer).not.toHaveBeenCalled();
    expect(api.leaveMission).not.toHaveBeenCalled();
    expect(await mine(db)).toEqual([]);
  });

  it('a session the server no longer accepts counts as signed out', async () => {
    const db = await sharedFile();
    jest.mocked(api.reachServer).mockResolvedValue({ ok: false, error: { code: 'session_revoked', message: 'Signed out.' } });
    const result = await leave(db, M, ME, { keepCopy: true });
    expect(result).toMatchObject({ ok: false, error: { code: 'signed_out' } });
    expect(await mine(db)).toEqual([]);
  });

  it("the server can't be reached: says so, makes no copy", async () => {
    const db = await sharedFile();
    jest.mocked(api.reachServer).mockResolvedValue({ ok: false, error: { code: 'unknown', message: 'Something went wrong. Try again.' } });
    const result = await leave(db, M, ME, { keepCopy: true });
    expect(result).toEqual({
      ok: false,
      error: { code: 'unknown', message: "Couldn't reach the server, so you're still in Op Northfield. Try Leave again in a moment." },
    });
    expect(api.leaveMission).not.toHaveBeenCalled();
    expect(await mine(db)).toEqual([]);
  });

  it.each<[string, string, number?]>([
    ['account_disabled', "This account has been disabled, so it can't share. Contact support if you think that's a mistake."],
    ['account_pending_deletion', "This account is set to be deleted, so it can't share. Sign in again and keep the account, then tap Leave again."],
    ['email_not_confirmed', "Your email isn't confirmed yet, so you can't share. Enter the code we emailed you, then tap Leave again."],
    ['rate_limited', 'Too many tries in a short time. Wait 30 seconds, then tap Leave again.', 30],
  ])('the server check refuses (%s): says why and what to do, makes no copy', async (...[code, tail, waitSeconds]) => {
    const db = await sharedFile();
    jest.mocked(api.reachServer).mockResolvedValue({ ok: false, error: { code, message: 'x', ...(waitSeconds === undefined ? {} : { waitSeconds }) } });
    const result = await leave(db, M, ME, { keepCopy: true });
    expect(result).toEqual({ ok: false, error: { code, message: `You're still in Op Northfield. ${tail}` } });
    expect(api.leaveMission).not.toHaveBeenCalled();
    expect(await mine(db)).toEqual([]);
  });

  it("a copy that can't be made: not left", async () => {
    const db = await sharedFile();
    jest.spyOn(db, 'writeTransaction').mockRejectedValueOnce(new Error('disk full'));
    jest.spyOn(console, 'error').mockImplementationOnce(() => {});

    const result = await leave(db, M, ME, { keepCopy: true });

    expect(result).toEqual({
      ok: false,
      error: { code: 'copy_failed', message: "Couldn't make the copy on this device, so you're still in Op Northfield. Try Leave again." },
    });
    expect(api.leaveMission).not.toHaveBeenCalled();
  });

  it('a mission no longer on the device: nothing to leave', async () => {
    const db = createSqlTestDb({ synced: true });
    const result = await leave(db, M, ME, { keepCopy: true });
    expect(result).toMatchObject({ ok: false, error: { code: 'not_found' } });
    expect(api.leaveMission).not.toHaveBeenCalled();
  });

  it('refused after the copy was made: the copy is kept (never deleted), and the message says what to do', async () => {
    const db = await sharedFile();
    await emptyUploadQueue(db);
    jest.mocked(api.leaveMission).mockResolvedValue(refused);

    const result = await leave(db, M, ME, { keepCopy: true });

    expect(result).toEqual({
      ok: false,
      error: {
        code: 'owner_cannot_leave',
        message:
          "Leaving Op Northfield didn't work, so you're still in the shared mission. Your copy is kept on this device. You own this mission, so you can't leave it. Delete it from your Missions list instead.",
      },
    });
    const copy = await copyOf(db, sentToken());
    expect((await listed(db)).sort()).toEqual([M, copy].sort());
    expect(await has(db, 'SELECT 1 FROM map_items WHERE mission_id = ?', [copy])).toBe(true);
    // The copy is personal: kept on this phone, never queued.
    expect(await db.getAll('SELECT data FROM ps_crud')).toEqual([]);
  });

  it('refused without a copy: says so, still in the mission', async () => {
    const db = await sharedFile();
    jest.mocked(api.leaveMission).mockResolvedValue(refused);
    const result = await leave(db, M, ME, { keepCopy: false });
    expect(result).toEqual({
      ok: false,
      error: {
        code: 'owner_cannot_leave',
        message: "Leaving Op Northfield didn't work, so you're still in the shared mission. You own this mission, so you can't leave it. Delete it from your Missions list instead.",
      },
    });
    expect(await listed(db)).toEqual([M]);
  });

  it('no answer after the copy (it may have reached the server): the copy is kept, and the message says what to check', async () => {
    const db = await sharedFile();
    jest.mocked(api.leaveMission).mockResolvedValue(offline);

    const result = await leave(db, M, ME, { keepCopy: true });

    expect(result).toEqual({
      ok: false,
      error: {
        code: 'offline',
        message:
          'The connection dropped while leaving Op Northfield, so it may not have gone through. Your copy is kept on this device. If Op Northfield is still on your Missions list, tap Leave again.',
      },
    });
    expect((await listed(db)).sort()).toEqual([M, await copyOf(db, sentToken())].sort());
  });

  it.each(['unknown', 'unavailable'])("the server had a problem answering (%s): says so, not that the connection dropped; the copy is kept", async (code) => {
    const db = await sharedFile();
    jest.mocked(api.leaveMission).mockResolvedValue({ ok: false, error: { code, message: 'Something went wrong. Try again.' } });

    const result = await leave(db, M, ME, { keepCopy: true });

    expect(result).toEqual({
      ok: false,
      error: {
        code,
        message:
          "RTAP's server had a problem, so we can't tell whether you left Op Northfield. Your copy is kept on this device. If Op Northfield is still on your Missions list, wait a moment, then tap Leave again.",
      },
    });
    expect((await listed(db)).sort()).toEqual([M, await copyOf(db, sentToken())].sort());
  });

  it('not_found (no longer a member, e.g. left on another device): the copy is kept, the original hidden, and the message says so', async () => {
    const db = await sharedFile();
    jest.mocked(api.leaveMission).mockResolvedValue({ ok: false, error: { code: 'not_found', message: 'Not found.' } });

    const result = await leave(db, M, ME, { keepCopy: true });

    expect(result).toEqual({
      ok: false,
      error: {
        code: 'not_found',
        message:
          "You're no longer in Op Northfield, so there was nothing to leave: an earlier Leave may have gone through, or you left or were removed on another device. Your copy is kept on this device. Op Northfield is off your Missions list now; there's nothing else to do.",
      },
    });
    const copy = await copyOf(db, sentToken());
    expect(await has(db, 'SELECT 1 FROM map_items WHERE mission_id = ?', [copy])).toBe(true);
    expect(await listed(db)).toEqual([copy]);
  });

  it('signed out when asked to leave (the session was refused): says to sign in; the copy is kept', async () => {
    const db = await sharedFile();
    jest.mocked(api.leaveMission).mockResolvedValue({ ok: false, error: { code: 'session_revoked', message: 'Your session ended.' } });
    const result = await leave(db, M, ME, { keepCopy: true });
    expect(result).toEqual({
      ok: false,
      error: { code: 'signed_out', message: "You're signed out, so you're still in Op Northfield. Your copy is kept on this device. Sign in, then tap Leave again." },
    });
  });

  it('not_found, then Leave tapped again: nothing to leave, no second copy', async () => {
    const db = await sharedFile();
    jest.mocked(api.leaveMission).mockResolvedValue({ ok: false, error: { code: 'not_found', message: 'Not found.' } });
    await leave(db, M, ME, { keepCopy: true });
    const first = sentToken();

    const again = await leave(db, M, ME, { keepCopy: true });

    expect(again).toEqual({ ok: false, error: { code: 'not_found', message: "That mission isn't on this device any more, so there's nothing to leave." } });
    expect(api.leaveMission).toHaveBeenCalledTimes(1);
    expect(await mine(db)).toEqual([{ id: await copyOf(db, first) }]);
  });

  it('not_found without a copy: hidden, and says so', async () => {
    const db = await sharedFile();
    jest.mocked(api.leaveMission).mockResolvedValue({ ok: false, error: { code: 'not_found', message: 'Not found.' } });
    const result = await leave(db, M, ME, { keepCopy: false });
    expect(result).toMatchObject({
      ok: false,
      error: { message: "You're no longer in Op Northfield, so there was nothing to leave: an earlier Leave may have gone through, or you left or were removed on another device. Op Northfield is off your Missions list now; there's nothing else to do." },
    });
    expect(await listed(db)).toEqual([]);
  });

  describe('the refusal says what to do next', () => {
    it.each<[string, string, string, number?]>([
      ['callsign_required', 'Set a callsign first.', 'Set a callsign so your team can see who you are, then tap Leave again.'],
      ['rate_limited', 'Too many tries. Wait 60 s.', 'Too many tries in a short time. Wait 60 seconds, then tap Leave again.', 60],
      ['owner_cannot_leave', "The owner can't leave; delete the mission instead.", "You own this mission, so you can't leave it. Delete it from your Missions list instead."],
      ['sharing_disabled', 'Sharing is currently unavailable.', "Sharing is switched off for now, so it didn't go through. Your missions still work on this device; tap Leave again later."],
      ['permission_denied', "You can't do that.", "RTAP couldn't do that. Update the app, then tap Leave again."],
    ])('%s', async (...[code, message, tail, waitSeconds]) => {
      const db = await sharedFile();
      jest.mocked(api.leaveMission).mockResolvedValue({ ok: false, error: { code, message, ...(waitSeconds === undefined ? {} : { waitSeconds }) } });
      const result = await leave(db, M, ME, { keepCopy: true });
      expect(result).toEqual({
        ok: false,
        error: { code, message: `Leaving Op Northfield didn't work, so you're still in the shared mission. Your copy is kept on this device. ${tail}` },
      });
    });
  });

  describe('a leave tried again', () => {
    const pending = (db: AppDb) => db.getAll<{ mission_id: string; token: string }>('SELECT mission_id, token FROM pending_leaves');
    const tokens = () => jest.mocked(api.leaveMission).mock.calls.map((c) => c[1]);

    it('refused, then Keep a copy again: the same token, one copy', async () => {
      const db = await sharedFile();
      jest.mocked(api.leaveMission).mockResolvedValueOnce(refused);

      await leave(db, M, ME, { keepCopy: true });
      expect(await pending(db)).toEqual([{ mission_id: M, token: sentToken() }]);
      const result = await leave(db, M, ME, { keepCopy: true });

      const [first, second] = tokens();
      expect(second).toBe(first);
      expect(result).toEqual({ ok: true, value: await copyOf(db, first) });
      expect(await mine(db)).toEqual([{ id: await copyOf(db, first) }]);
      expect(await pending(db)).toEqual([]);
    });

    it('the copy deleted, then tried again: a fresh token (the deleted copy never blocks it)', async () => {
      const db = await sharedFile();
      jest.mocked(api.leaveMission).mockResolvedValueOnce(refused);
      await leave(db, M, ME, { keepCopy: true });
      const first = sentToken();
      expect(await deleteMission(ctxOf(db), await copyOf(db, first))).toEqual({ ok: true, value: undefined });

      await leave(db, M, ME, { keepCopy: true });

      const second = sentToken();
      expect(second).not.toBe(first);
      expect(await mine(db)).toEqual([{ id: await copyOf(db, second) }]);
    });

    it.each<[boolean, string]>([
      [true, 'You left Op Northfield. Your copy is kept on this device.'],
      [false, 'You left Op Northfield.'],
    ])(
      'applied but unanswered (keep a copy: %s), tried again and answered not_found, then its departure listed: the same token, this device left, one copy',
      async (keepCopy, line) => {
        const db = await sharedFile();
        jest.mocked(api.leaveMission).mockResolvedValueOnce(offline);
        await leave(db, M, ME, { keepCopy });
        // The server did apply it: the account is no longer a member.
        jest.mocked(api.leaveMission).mockResolvedValueOnce({ ok: false, error: { code: 'not_found', message: 'Not found.' } });

        await leave(db, M, ME, { keepCopy });

        const [first, second] = tokens();
        expect(second).toBe(first);
        // Hidden, and the token kept: the departure it made is still to come.
        expect(await listed(db)).toEqual(keepCopy ? [await copyOf(db, first)] : []);
        expect(await pending(db)).toEqual([{ mission_id: M, token: first }]);

        jest.mocked(api.myDepartures).mockResolvedValue(ok([departure('left', false, { token: first, keepCopy })]));
        await checkDepartures(db, ME);

        expect(await notices(db)).toEqual([line]);
        expect(await listed(db)).toEqual(keepCopy ? [await copyOf(db, first)] : []);
        expect(await mine(db)).toEqual(keepCopy ? [{ id: await copyOf(db, first) }] : []);
        expect(await pending(db)).toEqual([]);
      },
    );

    it.each<[string, { ok: false; error: { code: string; message: string } }, string]>([
      ['no answer', offline, 'Your copy is kept on this device.'],
      ['a server error', { ok: false, error: { code: 'unavailable', message: 'Down.' } }, 'Your copy is kept on this device.'],
      ['not_found', { ok: false, error: { code: 'not_found', message: 'Not found.' } }, 'Your copy is kept on this device.'],
    ])('a copy kept on an unanswered try, then tried again without a copy and %s: the message says the copy is kept', async (_what, answer, line) => {
      const db = await sharedFile();
      jest.mocked(api.leaveMission).mockResolvedValueOnce(offline).mockResolvedValueOnce(answer);
      await leave(db, M, ME, { keepCopy: true });

      const result = await leave(db, M, ME, { keepCopy: false });

      expect(result.ok).toBe(false);
      expect(!result.ok && result.error.message).toContain(line);
      expect(await mine(db)).toEqual([{ id: await copyOf(db, tokens()[0]) }]);
    });

    it('a copy made on an earlier try and then deleted: a fresh token, even after a try without a copy', async () => {
      const db = await sharedFile();
      jest.mocked(api.leaveMission).mockResolvedValueOnce(refused).mockResolvedValueOnce(refused);
      await leave(db, M, ME, { keepCopy: true });
      await leave(db, M, ME, { keepCopy: false });
      const [first, second] = tokens();
      expect(second).toBe(first);
      expect(await deleteMission(ctxOf(db), await copyOf(db, first))).toEqual({ ok: true, value: undefined });

      await leave(db, M, ME, { keepCopy: true });

      const third = sentToken();
      expect(third).not.toBe(first);
      expect(await mine(db)).toEqual([{ id: await copyOf(db, third) }]);
    });

    it('a leave never answered, then its departure handled: the pending token goes with it', async () => {
      const db = await sharedFile();
      jest.mocked(api.leaveMission).mockResolvedValueOnce(offline);
      await leave(db, M, ME, { keepCopy: true });
      expect(await pending(db)).toHaveLength(1);

      jest.mocked(api.myDepartures).mockResolvedValue(ok([departure('left', false, { token: sentToken() })]));
      await checkDepartures(db, ME);

      expect(await pending(db)).toEqual([]);
      expect(await mine(db)).toEqual([{ id: await copyOf(db, sentToken()) }]);
    });

    it.each<[boolean, string]>([
      [true, 'You left Op Northfield. Your copy is kept on this device.'],
      [false, 'You left Op Northfield.'],
    ])('applied but unanswered (keep a copy: %s), then its departure listed: the notice says this device left, not another', async (keepCopy, line) => {
      const db = await sharedFile();
      jest.mocked(api.leaveMission).mockResolvedValueOnce(offline);
      await leave(db, M, ME, { keepCopy });

      jest.mocked(api.myDepartures).mockResolvedValue(ok([departure('left', false, { token: sentToken(), keepCopy })]));
      await checkDepartures(db, ME);

      expect(await notices(db)).toEqual([line]);
      expect(await pending(db)).toEqual([]);
    });

    it('applied but unanswered, then sync takes the mission off: the notice says this device left', async () => {
      const db = await sharedFile();
      watch(db);
      await until(async () => (await listed(db)).length === 1);
      jest.mocked(api.leaveMission).mockResolvedValueOnce(offline);
      await leave(db, M, ME, { keepCopy: false });
      jest.mocked(api.myDepartures).mockResolvedValue(ok([departure('left', false, { token: sentToken(), keepCopy: false })]));

      await syncRemoves(db);
      await until(async () => (await notices(db)).length === 1);
      expect(await notices(db)).toEqual(['You left Op Northfield.']);
    });

    it("another device's leave (a different token) still says another device", async () => {
      const db = await sharedFile();
      jest.mocked(api.leaveMission).mockResolvedValueOnce(refused);
      await leave(db, M, ME, { keepCopy: true });

      jest.mocked(api.myDepartures).mockResolvedValue(ok([departure('left', false, { token: TOKEN2 })]));
      await checkDepartures(db, ME);

      expect(await notices(db)).toEqual([]);
    expect(await noted(db)).toEqual(['left (dismissed)']);
    });

    it('an upload refused as mission_departing while the leave awaits its answer: no notice once it succeeds', async () => {
      const db = await sharedFile();
      await emptyUploadQueue(db);
      await db.execute('UPDATE map_items SET name = ?, updated_at = ? WHERE id = ?', ['HOS-1 moved', 5, ITEM]);
      const connector = createConnector({
        ownsFile: () => true,
        onUnavailable: jest.fn(),
        onProblems: jest.fn(),
        onLimits: jest.fn(),
        onMissionDeparting: (tx, missionId, departing) => departingInUpload(tx, missionId, ME, NOW, departing),
        onDeparted: jest.fn(),
      });
      jest.mocked(api.leaveMission).mockImplementation(async (_m, token, keepCopy) => {
        // The server applied the leave; a queued upload hears of it first.
        globalThis.fetch = jest.fn(
          async () =>
            new Response(JSON.stringify({ code: 'mission_departing', detail: 'You are no longer a member.', data: { index: 0, reason: 'left', token, keep_copy: keepCopy } }), {
              status: 422,
              headers: { 'Content-Type': 'application/json' },
            }),
        ) as unknown as typeof fetch;
        await connector.uploadData(sqlTestPowerSync(db));
        return ok(undefined);
      });

      expect(await leave(db, M, ME, { keepCopy: true })).toEqual({ ok: true, value: await copyOf(db, sentToken()) });

      expect(await notices(db)).toEqual([]);
      expect(await db.getOptional<{ name: string }>('SELECT name FROM map_items WHERE mission_id = ?', [await copyOf(db, sentToken())])).toEqual({ name: 'HOS-1 moved' });
    });

    it('a refused leave, then removed: the pending token goes, so a later leave gets a fresh copy', async () => {
      const db = await sharedFile();
      jest.mocked(api.leaveMission).mockResolvedValueOnce(refused);
      await leave(db, M, ME, { keepCopy: true });
      const first = sentToken();

      await member(db, ME, 'departing', 'removed', TOKEN2);
      watch(db);
      await until(() => jest.mocked(api.ackDeparture).mock.calls.length === 1);
      expect(await pending(db)).toEqual([]);

      // Invited back, then left again with a copy: not the first leave's token.
      await member(db, ME, 'active');
      await until(async () => (await listed(db)).includes(M));
      await leave(db, M, ME, { keepCopy: true });
      expect(sentToken()).not.toBe(first);
    });

    it('a leave never answered, then sync takes the mission off before any check: the pending token goes too', async () => {
      const db = await sharedFile();
      watch(db);
      await until(async () => (await listed(db)).length === 1);
      jest.mocked(api.leaveMission).mockResolvedValueOnce(offline);
      await leave(db, M, ME, { keepCopy: true });
      expect(await pending(db)).toHaveLength(1);
      jest.mocked(api.myDepartures).mockResolvedValue(ok([departure('left', false, { token: sentToken() })]));

      await syncRemoves(db);
      await until(async () => (await pending(db)).length === 0);
    });

    it('a rejoin clears a pending token', async () => {
      const db = await sharedFile();
      await db.execute('INSERT INTO pending_leaves (id, mission_id, token, created_at) VALUES (?, ?, ?, ?)', [M, M, TOKEN, 1]);
      await db.execute('INSERT INTO departed_missions (id, mission_id, departed_at, created_at) VALUES (?, ?, ?, ?)', [M, M, '', 1]);

      await checkDepartures(db, ME, { syncing: true });

      expect(await listed(db)).toContain(M);
      expect(await pending(db)).toEqual([]);
    });

    it('success clears the pending token', async () => {
      const db = await sharedFile();
      await leave(db, M, ME, { keepCopy: true });
      expect(await pending(db)).toEqual([]);
    });
  });
});
