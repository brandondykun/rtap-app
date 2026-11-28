import type { AppDb } from '@/lib/db/app-db';
import { Tables } from '@/lib/db/schema';

import { addNotice } from './notices';

type Row = { mission_id: string; mission_name: string; callsign: string; callsign_note: string };

/** The synced table's stored name: the view's name wouldn't wake the watch when sync writes rows. */
const MEMBERS_TABLE = `synced_${Tables.missionMembers}`;

/**
 * Tells the member once, on Missions, when their callsign in a mission was numbered or kept (the server's note on their
 * own active row). One notice per mission, kind and callsign, kept once dismissed, so a re-emit or restart adds none.
 * `accountCallsign` is read when a note is seen (the account's own callsign, named in the notice). Returns the stop.
 */
export function watchCallsignNotes(db: AppDb, myPublicId: string, accountCallsign: () => string): () => void {
  const sub = db
    .watch<Row>(
      `SELECT m.mission_id, COALESCE(x.name, '') AS mission_name, m.callsign, m.callsign_note
       FROM ${Tables.missionMembers} m LEFT JOIN ${Tables.missions} x ON x.id = m.mission_id
       WHERE m.public_id = ? AND m.state = 'active' AND m.callsign_note IN ('numbered', 'kept')`,
      [myPublicId],
      [MEMBERS_TABLE, Tables.missions],
    )
    .subscribe({
      next: (rows) => {
        // The account's callsign isn't known yet: wait for the next emit rather than store a notice that can't be corrected.
        const account = accountCallsign();
        if (account === '') return;
        for (const r of rows) {
          void addNotice(db, {
            missionId: r.mission_id,
            missionName: r.mission_name,
            reason: r.callsign_note === 'numbered' ? 'callsign_numbered' : 'callsign_kept',
            departedAt: '',
            now: Date.now(),
            callsign: r.callsign,
            otherCallsign: account,
          }).catch((error: unknown) => console.error('[sharing] callsign notice failed', error));
        }
      },
      error: (error: unknown) => console.error('[sharing] callsign watch failed', error),
    });
  return () => sub.unsubscribe();
}
