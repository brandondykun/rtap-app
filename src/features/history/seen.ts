import { distinctUntilChanged, map, type Observable } from 'rxjs';

import { writeViewState } from '@/features/missions/commands';
import type { AppDb } from '@/lib/db/app-db';
import { Tables } from '@/lib/db/schema';
import { READ_ONLY_SYNCED_TABLES } from '@/lib/db/sync-config';

import { LISTED_EVENT } from './repository';

/*
 * What's new in a mission's Activity, on this device: anyone else's listed server events past the newest one seen
 * (`mission_view_state.activity_seen_event`). Told by the server's event ids, which follow the order it recorded them,
 * not by when a change was made: a teammate's change made offline and synced later is still new, however old its time.
 */

const NEWEST_EVENT_SQL = `SELECT MAX(CAST(id AS INTEGER)) AS n FROM ${Tables.missionEvents} WHERE mission_id = ? AND ${LISTED_EVENT}`;

const SEEN_SQL = `SELECT activity_seen_event AS n FROM ${Tables.missionViewState} WHERE mission_id = ?`;

/** Whether anyone else's listed event is past the seen one; false until the mission has a seen one. */
const UNSEEN_SQL = `
  SELECT EXISTS (
    SELECT 1 FROM ${Tables.missionEvents}
    WHERE mission_id = ? AND ${LISTED_EVENT} AND COALESCE(actor_public_id = ?, 0) = 0
      AND CAST(id AS INTEGER) > (${SEEN_SQL})
  ) AS unseen`;

/** The newest event seen in the mission's Activity on this device; null when none is recorded yet. */
export async function readActivitySeen(db: AppDb, missionId: string): Promise<number | null> {
  const row = await db.getOptional<{ n: number | null }>(SEEN_SQL, [missionId]);
  return row?.n ?? null;
}

/** Records every event the mission has now as seen (0 when it has none yet). */
export async function markActivitySeen(db: AppDb, missionId: string, now: number): Promise<void> {
  await db.writeTransaction(async (tx) => {
    const newest = await tx.getOptional<{ n: number | null }>(NEWEST_EVENT_SQL, [missionId]);
    await writeViewState(tx, now, missionId, { activity_seen_event: newest?.n ?? 0 });
  });
}

/** The first time the mission is opened on this device, its history so far counts as seen: only what comes after is new. */
export async function startActivitySeen(db: AppDb, missionId: string, now: number): Promise<void> {
  if ((await readActivitySeen(db, missionId)) === null) await markActivitySeen(db, missionId, now);
}

/**
 * Whether the mission has anything new for this account (`selfPublicId`'s own changes never are). Watches the events'
 * synced table by its stored name: the view's name wouldn't wake it when sync writes new events.
 */
export function observeActivityUnseen(db: AppDb, missionId: string, selfPublicId: string | null): Observable<boolean> {
  return db.watch<{ unseen: number }>(UNSEEN_SQL, [missionId, selfPublicId, missionId], [...READ_ONLY_SYNCED_TABLES, Tables.missionViewState]).pipe(
    map((rows) => rows[0]?.unseen === 1),
    distinctUntilChanged(),
  );
}
