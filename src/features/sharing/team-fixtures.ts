/** Fixtures shared by the Team, Invite by ID and mission code tests: Op Northfield, shared, as sync writes it. */
import type { components } from '@/lib/api/schema';
import type { AppDb } from '@/lib/db/app-db';
import { makeTestContext } from '@/lib/db/test-database';
import { useAccount } from '@/stores/account';
import { usePhoneAccounts } from '@/stores/phone-accounts';

export const M = '01111111-1111-4111-8111-111111111111';
export const ME = 'MEME-2345';
export const OWNER = 'RAVN-2345';
export const BRAVO = 'BRAV-2345';
export const DAY = 86_400_000;

export type User = components['schemas']['User'];
export const user = (publicId: string): User => ({
  id: 'u-me',
  email: 'me@test',
  email_confirmed: true,
  needs_terms: false,
  public_id: publicId,
  date_joined: '2026-01-01T00:00:00Z',
  subscription: { plan: 'battalion', source: 'dev', expires_at: new Date(Date.now() + DAY).toISOString(), seats: 300 } as User['subscription'],
  subscription_ended_at: null, op_passes: [], live_locations: false, max_hosted_missions: 100,
});

/** Signed in and subscribed as `publicId`: the open account's file syncs. */
export function signIn(publicId = ME) {
  useAccount.setState({ user: user(publicId) });
  usePhoneAccounts.setState({ accounts: [{ userId: 'u-me', publicId, callsign: 'ME', email: 'me@test', file: 'me.db' }], openUserId: 'u-me' });
}

/** Writes rows as the sync service does: straight into the synced tables' storage. */
export const JOIN_CODE = 'K7MQ4XRT';
export async function serverMission(db: AppDb, membersCanInvite: number, owner: string, joinCode: string | null = JOIN_CODE) {
  const data = { name: 'Op Northfield', created_at: 1, updated_at: 1, members_can_invite: membersCanInvite, owner_public_id: owner, join_code: joinCode };
  await db.execute('INSERT OR REPLACE INTO ps_data__synced_missions (id, data) VALUES (?, ?)', [M, JSON.stringify(data)]);
}
export async function serverMember(db: AppDb, publicId: string, callsign: string, isOwner: boolean, joinedAt: string, who: { first_name?: string; last_name?: string; rank?: string; mission_callsign?: string; mission_rank?: string; callsign_note?: string; mission_role?: string; mission_leader?: number } = {}) {
  const data = { mission_id: M, public_id: publicId, callsign, ...who, is_owner: isOwner ? 1 : 0, state: 'active', departure_reason: '', joined_at: joinedAt };
  await db.execute('INSERT OR REPLACE INTO ps_data__synced_mission_members (id, data) VALUES (?, ?)', [`r-${publicId}`, JSON.stringify(data)]);
}

/** Op Northfield, shared: RAVEN owns it, K9-BRAVO is a member. `me` says which of them this phone is. */
export async function sharedMission(me: 'owner' | 'member', membersCanInvite = 0) {
  const ctx = makeTestContext({ synced: true });
  await serverMission(ctx.db, membersCanInvite, OWNER);
  await serverMember(ctx.db, OWNER, 'RAVEN', true, '2026-11-20T00:00:00Z');
  await serverMember(ctx.db, BRAVO, 'K9-BRAVO', false, '2026-11-21T00:00:00Z');
  signIn(me === 'owner' ? OWNER : BRAVO);
  return ctx;
}


/**
 * Sets whether a synced mission runs, as the server's row would say: started an hour ago, then running for a day more,
 * ended, stopped (past `runs_until`) or never started.
 */
export async function setRun(db: AppDb, missionId: string, run: 'running' | 'ended' | 'stopped' | 'not_started') {
  const iso = (ms: number) => new Date(ms).toISOString();
  const now = Date.now();
  const started = run === 'not_started' ? null : iso(now - 3_600_000);
  const ended = run === 'ended' ? iso(now - 60_000) : null;
  const until = run === 'running' ? iso(now + DAY) : run === 'not_started' ? null : iso(now - 60_000);
  await db.execute('UPDATE missions SET started_at = ?, ended_at = ?, runs_until = ? WHERE id = ?', [started, ended, until, missionId]);
}
