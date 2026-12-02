import type { AppDbTx } from '@/lib/db/app-db';
import { Tables } from '@/lib/db/schema';

import { copyMissionIn, lapseGeneration } from './copy-mission';

/**
 * Keeps edits the server set aside as `not_covered` (the account's own mission nothing pays for: frozen on the server,
 * so the next sync puts the original back) or `edited_while_lapsed` (a shared mission the account doesn't own, changed
 * while its subscription had ended, e.g. offline with a stale `/me`): copies the mission as the phone shows it, those edits
 * included, into "<name> (copy)" owned by the user, inside the upload's write. Lapsed copies have deterministic ids per
 * lapse (`endedAt`: `/me`'s `subscription_ended_at`, asked for just before when online, see `lapseGeneration`), so the
 * same edits sent again (or from the account's other phone) land in the same copy, and a later lapse gets a fresh copy
 * even when the user deleted the last one. Returns the copy's id, or null when the mission is no longer on the phone (nothing to copy; the
 * problem still says where changes would be).
 */
export async function keepLapsedEditsIn(tx: AppDbTx, missionId: string, myPublicId: string, endedAt: string | null | undefined, now: number): Promise<string | null> {
  return keepEditsIn(tx, missionId, myPublicId, lapseGeneration(endedAt), now);
}

/** The copy that keeps a member's edits to a mission that wasn't running: one per mission, so every such edit lands in it. */
export const NOT_RUNNING_GENERATION = 'not-running';

/**
 * Keeps edits the server set aside as `mission_not_running` (a member's edits to a mission its host had stopped, e.g.
 * made offline): in "<name> (copy)", the user's own, on this phone only. One copy per mission (`NOT_RUNNING_GENERATION`),
 * so later such edits join it. Returns the copy's id, or null when the mission is no longer on the phone.
 */
export function keepNotRunningEditsIn(tx: AppDbTx, missionId: string, myPublicId: string, now: number): Promise<string | null> {
  return keepEditsIn(tx, missionId, myPublicId, NOT_RUNNING_GENERATION, now);
}

async function keepEditsIn(tx: AppDbTx, missionId: string, myPublicId: string, generation: string, now: number): Promise<string | null> {
  if (!(await tx.getOptional(`SELECT 1 FROM ${Tables.missions} WHERE id = ?`, [missionId]))) return null;
  return copyMissionIn(tx, missionId, { purpose: 'lapsed', userPublicId: myPublicId, now, token: generation });
}
