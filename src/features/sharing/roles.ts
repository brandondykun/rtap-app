import { distinctUntilChanged, map, type Observable } from 'rxjs';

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
export type Member = { publicId: string; callsign: string; isOwner: boolean; joinedAt: string };

export type MissionAccess = { role: MissionRole; canInvite: boolean; members: Member[] };

type Row = { public_id: string; callsign: string; is_owner: number; state: string; joined_at: string; members_can_invite: number | null };

// Owner first, then by join time. The mission's switch comes along on every row (null in a file that doesn't sync).
const ACCESS_SQL = `
  SELECT public_id, callsign, is_owner, state, joined_at,
         (SELECT members_can_invite FROM ${Tables.missions} WHERE id = ?) AS members_can_invite
  FROM ${Tables.missionMembers}
  WHERE mission_id = ?
  ORDER BY is_owner DESC, joined_at, public_id`;

/** The synced table's stored name: the view's name wouldn't wake the watch when sync writes rows. */
const MEMBERS_TABLE = `synced_${Tables.missionMembers}`;

/** The access a set of member rows gives `myPublicId` (null when signed out: then nothing is shared with this phone). */
function accessOf(rows: Row[], myPublicId: string | null): MissionAccess {
  const mine = myPublicId === null ? undefined : rows.find((r) => r.public_id === myPublicId);
  const members = rows
    .filter((r) => r.state === 'active')
    .map((r) => ({ publicId: r.public_id, callsign: r.callsign, isOwner: r.is_owner === 1, joinedAt: r.joined_at }));
  if (!mine) return { role: 'local', canInvite: false, members: [] };
  const role: MissionRole = mine.state === 'departing' ? 'departing' : mine.is_owner === 1 ? 'owner' : 'member';
  const canInvite = role === 'owner' || (role === 'member' && mine.members_can_invite === 1);
  return { role, canInvite, members };
}

/**
 * The user's role in a mission, whether they may invite and answer join requests (the owner always; a member while the
 * mission's "Members can invite" is on), and its active members, owner first. Live: follows sync.
 */
export function observeMissionAccess(db: AppDb, missionId: string, myPublicId: string | null): Observable<MissionAccess> {
  return db.watch<Row>(ACCESS_SQL, [missionId, missionId], [MEMBERS_TABLE, Tables.missions]).pipe(
    map((rows) => accessOf(rows, myPublicId)),
    distinctUntilChanged((a, b) => JSON.stringify(a) === JSON.stringify(b)),
  );
}

/** A shared mission the user can only look at: they're a member (not its owner) and their subscription has ended. */
export const isViewOnly = (role: MissionRole, lapsed: boolean): boolean => lapsed && role === 'member';
