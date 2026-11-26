import type { AppDbTx } from '@/lib/db/app-db';
import { Tables } from '@/lib/db/schema';

import { copyMissionIn } from './copy-mission';

/**
 * Keeps edits the server set aside as `edited_while_lapsed` (a shared mission the account doesn't own, changed while its
 * subscription had ended, e.g. offline with a stale `/me`): copies the mission as the phone shows it, those edits
 * included, into "<name> (copy)" owned by the user, inside the upload's write. Lapsed copies have deterministic ids, so
 * the same edits sent again (or from the account's other phone) land in the same copy. Returns the copy's id, or null
 * when the mission is no longer on the phone (nothing to copy; the problem still says where changes would be).
 */
export async function keepLapsedEditsIn(tx: AppDbTx, missionId: string, myPublicId: string, now: number): Promise<string | null> {
  if (!(await tx.getOptional(`SELECT 1 FROM ${Tables.missions} WHERE id = ?`, [missionId]))) return null;
  return copyMissionIn(tx, missionId, { purpose: 'lapsed', userPublicId: myPublicId, now });
}
