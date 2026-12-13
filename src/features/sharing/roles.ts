import { distinctUntilChanged, map, of, type Observable } from 'rxjs';

import type { AppDb } from '@/lib/db/app-db';
import { Tables } from '@/lib/db/schema';

/**
 * The user's place in a mission: its `owner`, an active `member`, `departing` (removed or the mission deleted, the
 * phone still to copy it), or `local`: not shared, or in a file that doesn't sync (no member rows).
 *
 * A mission in a syncing file that hasn't uploaded yet (no member rows) is also `local`: the owner, not shared yet. Tell
 * it apart from a non-syncing file by the file's sync state, not the role.
 */
export type MissionRole = 'owner' | 'member' | 'departing' | 'local';

/** An active member of a mission, as sync sends it. */
export type Member = {
  publicId: string;
  callsign: string;
  firstName: string;
  lastName: string;
  rank: string;
  /** Their callsign and rank in this mission only ('' when they use their account's). */
  missionCallsign: string;
  missionRank: string;
  /** Their role in this mission: a 2525D dismounted individual entity, '' for Unspecified; and the leader mark. */
  missionRole: string;
  missionLeader: boolean;
  /** Why the mission callsign differs from the one asked for: `numbered` or `kept`, else ''. */
  callsignNote: '' | 'numbered' | 'kept';
  isOwner: boolean;
  joinedAt: string;
};

/** `joinedAt`: when the user joined (ISO text, as synced); null without a member row of theirs. */
export type MissionAccess = { role: MissionRole; canInvite: boolean; members: Member[]; joinedAt: string | null };

type Row = {
  public_id: string;
  callsign: string;
  first_name: string | null;
  last_name: string | null;
  rank: string | null;
  mission_callsign: string | null;
  mission_rank: string | null;
  mission_role: string | null;
  mission_leader: number | null;
  callsign_note: string | null;
  is_owner: number;
  state: string;
  joined_at: string;
  members_can_invite: number | null;
};

// Owner first, then by join time. The mission's switch comes along on every row (null in a file that doesn't sync).
const ACCESS_SQL = `
  SELECT public_id, callsign, first_name, last_name, rank, mission_callsign, mission_rank, mission_role, mission_leader, callsign_note,
         is_owner, state, joined_at,
         (SELECT members_can_invite FROM ${Tables.missions} WHERE id = ?) AS members_can_invite
  FROM ${Tables.missionMembers}
  WHERE mission_id = ?
  ORDER BY is_owner DESC, joined_at, public_id`;

/** The synced table's stored name: the view's name wouldn't wake the watch when sync writes rows. */
const MEMBERS_TABLE = `synced_${Tables.missionMembers}`;
/** Sync writes a mission's server marks (`sync_only`) to its synced row. */
const MISSIONS_TABLE = `synced_${Tables.missions}`;

/** The access a set of member rows gives `myPublicId` (null when signed out: then nothing is shared with this phone). */
function accessOf(rows: Row[], myPublicId: string | null): MissionAccess {
  const mine = myPublicId === null ? undefined : rows.find((r) => r.public_id === myPublicId);
  const members = rows
    .filter((r) => r.state === 'active')
    .map((r): Member => ({
      publicId: r.public_id,
      callsign: r.callsign,
      firstName: r.first_name ?? '',
      lastName: r.last_name ?? '',
      rank: r.rank ?? '',
      missionCallsign: r.mission_callsign ?? '',
      missionRank: r.mission_rank ?? '',
      missionRole: r.mission_role ?? '',
      missionLeader: r.mission_leader === 1,
      callsignNote: r.callsign_note === 'numbered' || r.callsign_note === 'kept' ? r.callsign_note : '',
      isOwner: r.is_owner === 1,
      joinedAt: r.joined_at,
    }));
  if (!mine) return { role: 'local', canInvite: false, members: [], joinedAt: null };
  const role: MissionRole = mine.state === 'departing' ? 'departing' : mine.is_owner === 1 ? 'owner' : 'member';
  const canInvite = role === 'owner' || (role === 'member' && mine.members_can_invite === 1);
  return { role, canInvite, members, joinedAt: mine.joined_at };
}

/**
 * The user's role in a mission, whether they may invite and answer join requests (the owner always; a member while the
 * mission's "Members can add people" is on), and its active members, owner first. Live: follows sync.
 */
export function observeMissionAccess(db: AppDb, missionId: string, myPublicId: string | null): Observable<MissionAccess> {
  return db.watch<Row>(ACCESS_SQL, [missionId, missionId], [MEMBERS_TABLE, Tables.missions]).pipe(
    map((rows) => accessOf(rows, myPublicId)),
    distinctUntilChanged((a, b) => JSON.stringify(a) === JSON.stringify(b)),
  );
}

/**
 * A shared mission the user can only look at: they're a member (not its host) and it isn't running (as synced, see
 * `mission-run.ts`).
 */
export const isViewOnly = (role: MissionRole, running: boolean): boolean => role === 'member' && !running;

/**
 * A mission shared with the user, as its card shows it: their role and how many active members it has (them included).
 *
 * - `host`: its host's callsign in the mission (their mission callsign, else their account's; '' when not synced yet).
 * - `syncOnly`: the server keeps it only to sync it across the owner's devices (never started): a personal mission, not
 *   a hosted one. False once started, and when the mission's row hasn't come down (no server mark).
 * - `isOwner`: the user owns it, departing or not: their own mission taken off the server (`not_covered`,
 *   `kept_on_device`) stays in its owner's group until its copy replaces it.
 */
export type MissionShare = { role: Exclude<MissionRole, 'local'>; members: number; host?: string; syncOnly?: boolean; isOwner?: boolean };

/** None: signed out, or nothing shared. The same map every time, so an empty answer never re-renders a list. */
const NO_SHARES: ReadonlyMap<string, MissionShare> = new Map();

const roleOf = (r: { is_owner: number; state: string }): Exclude<MissionRole, 'local'> =>
  r.state === 'departing' ? 'departing' : r.is_owner === 1 ? 'owner' : 'member';

/**
 * Every mission the user has a member row for, by mission id, with their role and its active member count, from one
 * query (for the Missions list, never one per card). A mission not in the map is only on this phone. Live: follows sync.
 */
export function observeMySharedMissions(db: AppDb, myPublicId: string | null): Observable<ReadonlyMap<string, MissionShare>> {
  if (myPublicId === null) return of(NO_SHARES);
  return db
    .watch<{ mission_id: string; is_owner: number; state: string; members: number; host: string | null; sync_only: number | null }>(
      `SELECT me.mission_id, me.is_owner, me.state,
              (SELECT COUNT(*) FROM ${Tables.missionMembers} m WHERE m.mission_id = me.mission_id AND m.state = 'active') AS members,
              (SELECT COALESCE(NULLIF(o.mission_callsign, ''), NULLIF(o.callsign, ''), o.public_id) FROM ${Tables.missionMembers} o
                 WHERE o.mission_id = me.mission_id AND o.is_owner = 1 LIMIT 1) AS host,
              (SELECT ms.sync_only FROM ${Tables.missions} ms WHERE ms.id = me.mission_id) AS sync_only
       FROM ${Tables.missionMembers} me WHERE me.public_id = ? ORDER BY me.mission_id`,
      [myPublicId],
      [MEMBERS_TABLE, MISSIONS_TABLE],
    )
    .pipe(
      map((rows): ReadonlyMap<string, MissionShare> =>
        rows.length === 0
          ? NO_SHARES
          : new Map(
              rows.map((r) => [r.mission_id, { role: roleOf(r), members: r.members, host: r.host ?? '', syncOnly: r.sync_only === 1, isOwner: r.is_owner === 1 }]),
            ),
      ),
      distinctUntilChanged(
        (a, b) =>
          a.size === b.size &&
          [...a].every(([id, s]) => {
            const o = b.get(id);
            return o?.role === s.role && o.members === s.members && o.host === s.host && o.syncOnly === s.syncOnly && o.isOwner === s.isOwner;
          }),
      ),
    );
}

/** What the user may do to a mission from its card: the owner (or a mission not shared) renames and deletes it, a member leaves it, a departing one offers neither. */
export function missionActions(role: MissionRole): { rename: boolean; remove: 'delete' | 'leave' | null } {
  if (role === 'owner' || role === 'local') return { rename: true, remove: 'delete' };
  if (role === 'member') return { rename: false, remove: 'leave' };
  return { rename: false, remove: null };
}

/** A member's name as Team shows it: their callsign, or their public ID when they have none. */
export const memberName = (member: Pick<Member, 'callsign' | 'publicId'>): string => member.callsign || member.publicId;
