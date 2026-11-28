import { map, type Observable } from 'rxjs';

import type { AppDb } from '@/lib/db/app-db';
import { Tables } from '@/lib/db/schema';

import type { NoticeReason } from './notices';

/**
 * The open mission is gone from this account (removed, force removed, deleted by its owner, or left on another phone):
 * why, its name, and the departure copy to open instead when one is on the phone.
 */
export type MissionGone = {
  reason: NoticeReason;
  name: string;
  copyId: string | null;
  /** A copy is known (made on the account's other phone) but hasn't synced to this phone yet. */
  awaitingCopy: boolean;
};

type Row = { departed: number; here: number; copy_id: string | null; copy_here: number; reason: string | null; mission_name: string | null };

/**
 * Watches whether `missionId` has gone while it is open: hidden after a departure, or no longer on the phone with a
 * notice saying why. Null while it is still the user's. The reason and name come from the mission's latest notice; the
 * copy is the one made here, else the notice's (made on the account's other phone), once it is on the phone.
 */
export function observeMissionGone(db: AppDb, missionId: string): Observable<MissionGone | null> {
  return db
    .watch<Row>(
      `SELECT
         EXISTS (SELECT 1 FROM ${Tables.departedMissions} WHERE mission_id = ?) AS departed,
         EXISTS (SELECT 1 FROM ${Tables.missions} WHERE id = ?) AS here,
         COALESCE(d.copy_id, n.copy_id) AS copy_id,
         EXISTS (SELECT 1 FROM ${Tables.missions} WHERE id = COALESCE(d.copy_id, n.copy_id)) AS copy_here,
         n.reason,
         n.mission_name
       FROM (SELECT 1) AS one
       LEFT JOIN ${Tables.departedMissions} d ON d.mission_id = ?
       LEFT JOIN (SELECT reason, mission_name, copy_id FROM ${Tables.sharingNotices} WHERE mission_id = ? AND reason NOT LIKE 'callsign_%' ORDER BY created_at DESC LIMIT 1) n ON 1`,
      [missionId, missionId, missionId, missionId],
      [Tables.departedMissions, Tables.missions, Tables.sharingNotices],
    )
    .pipe(
      map(([r]) => {
        if (!r) return null;
        const noticed = r.reason !== null;
        if (!r.departed && !(r.here === 0 && noticed)) return null;
        return { reason: (r.reason ?? '') as NoticeReason, name: r.mission_name ?? '', copyId: r.copy_here ? r.copy_id : null, awaitingCopy: r.copy_id !== null && !r.copy_here };
      }),
    );
}

/** Marks the mission's notices read: the map's popup already told the user. */
export const dismissMissionNotices = (db: AppDb, missionId: string, now: number) =>
  db.execute(`UPDATE ${Tables.sharingNotices} SET dismissed_at = ? WHERE mission_id = ? AND dismissed_at IS NULL`, [now, missionId]);
