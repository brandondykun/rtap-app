/**
 * @jest-environment node
 */
import { firstValueFrom } from 'rxjs';

import type { AppDb } from '@/lib/db/app-db';
import { insertRows } from '@/lib/db/insert-rows';
import { closeSqlTestDbs, createSqlTestDb } from '@/lib/db/sql-test-db';

import { isViewOnly, type MissionAccess, observeMissionAccess, observeMySharedMissions } from './roles';

const MISSION = '01111111-1111-4111-8111-111111111111';
const ME = 'MEME-2345';
const OWNER = 'OWNR-2345';
const OTHER = 'OTHR-2345';

type MemberRow = {
  id: string;
  public_id: string;
  callsign: string;
  is_owner: number;
  state: string;
  departure_reason?: string;
  joined_at: string;
  first_name?: string;
  last_name?: string;
  rank?: string;
  mission_callsign?: string;
  mission_rank?: string;
  callsign_note?: string;
  mission_role?: string | null;
  mission_leader?: number | boolean | null;
};

/** Writes rows as the sync service does: straight into the synced tables' storage, bypassing the upload queue. */
async function serverMission(db: AppDb, membersCanInvite: number, owner = OWNER, syncOnly = 0): Promise<void> {
  const data = { name: 'Op Northfield', created_at: 1, updated_at: 1, members_can_invite: membersCanInvite, owner_public_id: owner, sync_only: syncOnly };
  await db.execute('INSERT OR REPLACE INTO ps_data__synced_missions (id, data) VALUES (?, ?)', [MISSION, JSON.stringify(data)]);
}

async function serverMembers(db: AppDb, rows: MemberRow[]): Promise<void> {
  for (const { id, ...rest } of rows) {
    const data = { mission_id: MISSION, departure_reason: '', ...rest };
    await db.execute('INSERT OR REPLACE INTO ps_data__synced_mission_members (id, data) VALUES (?, ?)', [id, JSON.stringify(data)]);
  }
}

const owner = (joined = '2026-11-20T00:00:00Z'): MemberRow => ({ id: 'r-owner', public_id: OWNER, callsign: 'RAVEN', is_owner: 1, state: 'active', joined_at: joined });
const me = (state = 'active'): MemberRow => ({ id: 'r-me', public_id: ME, callsign: 'K9-BRAVO', is_owner: 0, state, joined_at: '2026-11-22T00:00:00Z' });
const other = (): MemberRow => ({ id: 'r-other', public_id: OTHER, callsign: 'HAWK', is_owner: 0, state: 'active', joined_at: '2026-11-21T00:00:00Z' });

const access = (db: AppDb, myPublicId: string | null = ME) => firstValueFrom(observeMissionAccess(db, MISSION, myPublicId));

afterAll(closeSqlTestDbs);

describe('observeMissionAccess', () => {
  it('owner: can invite whatever the switch says; members are active rows, owner first, then by join time', async () => {
    const db = createSqlTestDb({ synced: true });
    await serverMission(db, 0, ME);
    await serverMembers(db, [
      { ...me(), is_owner: 1 },
      { ...owner(), is_owner: 0, public_id: 'LATE-2345', callsign: 'LATE', joined_at: '2026-11-23T00:00:00Z' },
      other(),
    ]);

    expect(await access(db)).toEqual({
      role: 'owner',
      canInvite: true,
      joinedAt: '2026-11-22T00:00:00Z',
      members: [
        { publicId: ME, callsign: 'K9-BRAVO', isOwner: true, joinedAt: '2026-11-22T00:00:00Z', firstName: '', lastName: '', rank: '', missionCallsign: '', missionRank: '', missionRole: '', missionLeader: false, callsignNote: '' },
        { publicId: OTHER, callsign: 'HAWK', isOwner: false, joinedAt: '2026-11-21T00:00:00Z', firstName: '', lastName: '', rank: '', missionCallsign: '', missionRank: '', missionRole: '', missionLeader: false, callsignNote: '' },
        { publicId: 'LATE-2345', callsign: 'LATE', isOwner: false, joinedAt: '2026-11-23T00:00:00Z', firstName: '', lastName: '', rank: '', missionCallsign: '', missionRank: '', missionRole: '', missionLeader: false, callsignNote: '' },
      ],
    });
  });

  it('member: canInvite follows the members-can-invite switch', async () => {
    const db = createSqlTestDb({ synced: true });
    await serverMission(db, 0);
    await serverMembers(db, [owner(), me(), other()]);

    const off = await access(db);
    expect(off.role).toBe('member');
    expect(off.canInvite).toBe(false);
    expect(off.members.map((m) => m.publicId)).toEqual([OWNER, OTHER, ME]);

    await serverMission(db, 1);
    expect(await access(db)).toMatchObject({ role: 'member', canInvite: true });
  });

  it('follows the switch live while watched', async () => {
    const db = createSqlTestDb({ synced: true });
    await serverMission(db, 1);
    await serverMembers(db, [owner(), me()]);
    // One subscription throughout, as the Team panel holds it.
    const seen: MissionAccess[] = [];
    let notify = () => {};
    const sub = observeMissionAccess(db, MISSION, ME).subscribe((a) => {
      seen.push(a);
      notify();
    });
    const until = (done: () => boolean) =>
      new Promise<void>((resolve) => {
        notify = () => done() && resolve();
        notify();
      });
    try {
      await until(() => seen.length === 1);
      expect(seen[0].canInvite).toBe(true);
      await serverMission(db, 0);
      await until(() => seen.length === 2);
      expect(seen.map((a) => a.canInvite)).toEqual([true, false]);
    } finally {
      sub.unsubscribe();
    }
  });

  it('departing: the own row is departing; it is not listed as a member and cannot invite', async () => {
    const db = createSqlTestDb({ synced: true });
    await serverMission(db, 1);
    await serverMembers(db, [owner(), { ...me('departing'), departure_reason: 'removed' }]);

    expect(await access(db)).toEqual({
      role: 'departing',
      canInvite: false,
      joinedAt: '2026-11-22T00:00:00Z',
      members: [{ publicId: OWNER, callsign: 'RAVEN', isOwner: true, joinedAt: '2026-11-20T00:00:00Z', firstName: '', lastName: '', rank: '', missionCallsign: '', missionRank: '', missionRole: '', missionLeader: false, callsignNote: '' }],
    });
  });

  it('members carry first name, last name and rank, each empty when the row has none', async () => {
    const db = createSqlTestDb({ synced: true });
    await serverMission(db, 1);
    await serverMembers(db, [owner(), { ...me(), first_name: 'Jane', last_name: 'Doe', rank: 'CPL' }]);

    const { members } = await access(db);
    expect(members.find((m) => m.publicId === ME)).toMatchObject({ firstName: 'Jane', lastName: 'Doe', rank: 'CPL' });
    expect(members.find((m) => m.publicId === OWNER)).toMatchObject({ firstName: '', lastName: '', rank: '' });
  });

  it('members carry the mission callsign, rank and note, empty when the row has none', async () => {
    const db = createSqlTestDb({ synced: true });
    await serverMission(db, 1);
    await serverMembers(db, [owner(), { ...me(), mission_callsign: 'GHOST', mission_rank: 'SGT', callsign_note: 'numbered' }]);

    const { members } = await access(db);
    expect(members.find((m) => m.publicId === ME)).toMatchObject({ missionCallsign: 'GHOST', missionRank: 'SGT', missionRole: '', missionLeader: false, callsignNote: 'numbered' });
    expect(members.find((m) => m.publicId === OWNER)).toMatchObject({ missionCallsign: '', missionRank: '', missionRole: '', missionLeader: false, callsignNote: '' });
  });

  it('members carry their role entity and leader mark', async () => {
    const db = createSqlTestDb({ synced: true });
    await serverMission(db, 1);
    await serverMembers(db, [owner(), { ...me(), mission_role: '110102', mission_leader: true }]);

    const { members } = await access(db);
    expect(members.find((m) => m.publicId === ME)).toMatchObject({ missionRole: '110102', missionLeader: true });
  });

  it('a row synced before roles existed (or with nulls) is Unspecified and not leader', async () => {
    const db = createSqlTestDb({ synced: true });
    await serverMission(db, 1);
    await serverMembers(db, [owner(), { ...me(), mission_role: null, mission_leader: null }]);

    const { members } = await access(db);
    for (const m of members) expect(m).toMatchObject({ missionRole: '', missionLeader: false });
  });

  it('local: a file that does not sync has no member rows', async () => {
    const db = createSqlTestDb();
    await insertRows(db, 'missions', [{ id: MISSION, name: 'Op Northfield', created_at: 1, updated_at: 1 }]);

    expect(await access(db)).toEqual({ role: 'local', canInvite: false, members: [], joinedAt: null });
  });

  it('local: a mission of a syncing file the server has not sent members for yet', async () => {
    const db = createSqlTestDb({ synced: true });
    await insertRows(db, 'missions', [{ id: MISSION, name: 'Op Northfield', created_at: 1, updated_at: 1 }]);

    expect(await access(db)).toEqual({ role: 'local', canInvite: false, members: [], joinedAt: null });
  });

  it('local: signed out (no public ID) even with member rows on the device', async () => {
    const db = createSqlTestDb({ synced: true });
    await serverMission(db, 1);
    await serverMembers(db, [owner(), me()]);

    expect((await access(db, null)).role).toBe('local');
  });
});

describe('observeMySharedMissions', () => {
  const shared = (db: AppDb, myPublicId: string | null = ME) => firstValueFrom(observeMySharedMissions(db, myPublicId));

  it('a shared mission: the role and how many active members, from one query', async () => {
    const db = createSqlTestDb({ synced: true });
    await serverMission(db, 0);
    await serverMembers(db, [owner(), me(), other(), { ...other(), id: 'r-gone', public_id: 'GONE-2345', state: 'departing' }]);
    expect(await shared(db)).toEqual(new Map([[MISSION, { role: 'member', members: 3, host: 'RAVEN', syncOnly: false, isOwner: false }]]));
  });

  it('the owner of a shared mission', async () => {
    const db = createSqlTestDb({ synced: true });
    await serverMission(db, 0, ME);
    await serverMembers(db, [{ ...me(), is_owner: 1 }, other()]);
    expect(await shared(db)).toEqual(new Map([[MISSION, { role: 'owner', members: 2, host: 'K9-BRAVO', syncOnly: false, isOwner: true }]]));
  });

  it('a mission of yours the server keeps only to sync (never started): syncOnly, and it follows the start', async () => {
    const db = createSqlTestDb({ synced: true });
    await serverMission(db, 0, ME, 1);
    await serverMembers(db, [{ ...me(), is_owner: 1 }]);
    expect(await shared(db)).toEqual(new Map([[MISSION, { role: 'owner', members: 1, host: 'K9-BRAVO', syncOnly: true, isOwner: true }]]));
    await serverMission(db, 0, ME, 0);
    expect((await shared(db)).get(MISSION)?.syncOnly).toBe(false);
  });

  it('nothing for a mission only on this device, or while signed out', async () => {
    const db = createSqlTestDb({ synced: true });
    await insertRows(db, 'missions', [{ id: MISSION, name: 'Op Northfield', created_at: 1, updated_at: 1 }]);
    expect((await shared(db)).size).toBe(0);
    await serverMembers(db, [owner(), me()]);
    expect((await shared(db, null)).size).toBe(0);
  });
});

describe('isViewOnly', () => {
  it('only a member of a mission that is not running is view-only', () => {
    expect(isViewOnly('member', false)).toBe(true);
    expect(isViewOnly('member', true)).toBe(false);
    expect(isViewOnly('owner', false)).toBe(false);
    expect(isViewOnly('departing', false)).toBe(false);
    expect(isViewOnly('local', true)).toBe(false);
  });
});
