import type { AppDb } from '@/lib/db/app-db';
import { Tables } from '@/lib/db/schema';

import { onPhoneSince } from './account-on-phone';
import { addNotice } from './notices';

type Row = { mission_id: string; mission_name: string; callsign: string; callsign_note: string; callsign_note_at: string | null };

/** The synced table's stored name: the view's name wouldn't wake the watch when sync writes rows. */
const MEMBERS_TABLE = `synced_${Tables.missionMembers}`;

/**
 * Tells the member once, on Missions, when their callsign in a mission was numbered or kept (the server's note on their
 * own active row). One notice per mission, kind and callsign, kept once dismissed, so a re-emit or restart adds none.
 * A note set before the account reached this phone (`callsign_note_at`) is kept dismissed: this phone didn't see it
 * happen. `accountCallsign` is read when a note is seen (the account's own callsign, named in the notice). Returns the stop.
 */
export function watchCallsignNotes(db: AppDb, myPublicId: string, accountCallsign: () => string): () => void {
  const sub = db
    .watch<Row>(
      `SELECT m.mission_id, COALESCE(x.name, '') AS mission_name, m.callsign, m.callsign_note, m.callsign_note_at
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
        void (async () => {
          const since = await onPhoneSince(db);
          for (const r of rows) {
            // Set before the account reached this phone: old news, kept dismissed so it isn't told here (a note with no
            // time, from an older server, is told).
            const at = r.callsign_note_at ? Date.parse(r.callsign_note_at) : NaN;
            await addNotice(db, {
              missionId: r.mission_id,
              missionName: r.mission_name,
              reason: r.callsign_note === 'numbered' ? 'callsign_numbered' : 'callsign_kept',
              departedAt: '',
              now: Date.now(),
              callsign: r.callsign,
              otherCallsign: account,
              dismissed: Number.isFinite(at) && at < since,
            });
          }
        })().catch((error: unknown) => console.error('[sharing] callsign notice failed', error));
      },
      error: (error: unknown) => console.error('[sharing] callsign watch failed', error),
    });
  return () => sub.unsubscribe();
}
