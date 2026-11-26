import type { Subscription } from 'rxjs';

import type { AppDb, AppDbTx } from '@/lib/db/app-db';
import { newId } from '@/lib/db/new-id';
import { Tables } from '@/lib/db/schema';
import type { MissionDeparting } from '@/lib/sync/connector';

import { ackDeparture, type Departure, leaveMission, myDepartures, reachServer, type SharingError, sharingMessage, type SharingResult } from './api';
import { copyId, copyMissionIn } from './copy-mission';
import { addNoticeIn, noticeReason, settleUnknownNoticeIn } from './notices';

/**
 * Departures: a shared mission this account no longer has keeps a copy on every phone (copy, notice, then acknowledge),
 * and the original is hidden until sync takes it off. No copy when the owner force removed the account, or the user
 * left without one (on any of the account's phones). Each departure has its token (the server's, or the leaving
 * phone's): the copy's ids derive from it, so all the account's phones build one copy per departure, and every
 * departure gets a fresh copy (a copy deleted after an earlier one never blocks it). The copy is upserted (rows deleted
 * from it stay deleted, edits to it are kept), so a crash between copy and acknowledgement repeats both harmlessly.
 */

/** The synced member table's stored name: the view's name wouldn't wake a watch when sync writes rows. */
const MEMBERS_TABLE = `synced_${Tables.missionMembers}`;

const onPhone = async (db: AppDbTx, missionId: string) =>
  (await db.getOptional(`SELECT 1 FROM ${Tables.missions} WHERE id = ?`, [missionId])) !== null;

/** Drops the mission's pending leave token (see `leaveToken`). */
const clearPendingIn = (tx: AppDbTx, missionId: string) => tx.execute(`DELETE FROM ${Tables.pendingLeaves} WHERE id = ?`, [missionId]);

const missionName = async (db: AppDbTx, missionId: string) =>
  (await db.getOptional<{ name: string }>(`SELECT name FROM ${Tables.missions} WHERE id = ?`, [missionId]))?.name ?? null;

/**
 * Hides a departed mission from the list until sync no longer has it (or it is active again). Its pending leave token
 * goes too: that leave is over (left, or overtaken by a removal), and a later leave after a rejoin needs a fresh copy.
 */
async function hideIn(tx: AppDbTx, missionId: string, departedAt: string, now: number): Promise<void> {
  await clearPendingIn(tx, missionId);
  if (await tx.getOptional(`SELECT 1 FROM ${Tables.departedMissions} WHERE mission_id = ?`, [missionId])) return;
  await tx.execute(`INSERT INTO ${Tables.departedMissions} (id, mission_id, departed_at, created_at) VALUES (?, ?, ?, ?)`, [missionId, missionId, departedAt, now]);
}

/** A departure: its mission, why ('' when not known), its time ('' when not known), its token, and whether a copy is kept. */
type Gone = { missionId: string; name: string; reason: Departure['reason'] | ''; departedAt: string; token: string | null; keepCopy: boolean };

/** Whether a departure leaves a copy: not when force removed, nor when the user left without one. */
const copies = (gone: Pick<Gone, 'reason' | 'keepCopy'>) => gone.reason !== 'force_removed' && gone.keepCopy;

/** The departure's notice, inside a write. The mission's pending leave token goes: that leave is over. */
async function noteIn(tx: AppDbTx, gone: Gone, now: number): Promise<void> {
  await clearPendingIn(tx, gone.missionId);
  await addNoticeIn(tx, { missionId: gone.missionId, missionName: gone.name, reason: noticeReason(gone.reason || null, gone.keepCopy), departedAt: gone.departedAt, now });
}

/**
 * The phone's side of a departure, in one write: the copy (made with the departure's token; none when `copies` says
 * so), the notice, and the original hidden. Nothing when the mission isn't on the phone. Throws for a copy with no token.
 */
async function depart(db: AppDb, gone: Gone, myPublicId: string): Promise<boolean> {
  const now = Date.now();
  return db.writeTransaction(async (tx) => {
    if (!(await onPhone(tx, gone.missionId))) return false;
    if (copies(gone)) {
      await copyMissionIn(tx, gone.missionId, { purpose: 'departure', token: gone.token ?? undefined, userPublicId: myPublicId, now });
    }
    await noteIn(tx, gone, now);
    await hideIn(tx, gone.missionId, gone.departedAt, now);
    return true;
  });
}

/** Departures being handled, by mission: one at a time, so a watch and a check never both copy. */
const inFlight = new Map<string, Promise<void>>();

function once(missionId: string, run: () => Promise<void>): Promise<void> {
  const running = inFlight.get(missionId);
  if (running) return running;
  const p = run().finally(() => inFlight.delete(missionId));
  inFlight.set(missionId, p);
  return p;
}

/** A pending departure: copy, notice, then acknowledge (sync then takes the mission off). Not on the phone: left for one that has it. */
const handlePending = (db: AppDb, gone: Gone, myPublicId: string) =>
  once(gone.missionId, async () => {
    if (!(await depart(db, gone, myPublicId))) return;
    const acked = await ackDeparture(gone.missionId);
    if (!acked.ok) console.warn('[sharing] departure not acknowledged yet', acked.error.code);
  });

/** A departure the server lists: pending ones handled, ended ones copied (if kept) and hidden if still here, else noted. */
async function handleListed(db: AppDb, d: Departure, myPublicId: string): Promise<void> {
  const gone: Gone = { missionId: d.mission_id, name: d.mission_name, reason: d.reason, departedAt: d.departed_at, token: d.token, keepCopy: d.keep_copy };
  if (d.pending) return handlePending(db, gone, myPublicId);
  await once(d.mission_id, async () => {
    if (await depart(db, gone, myPublicId)) return;
    await db.writeTransaction((tx) => noteIn(tx, gone, Date.now()));
  });
}

/**
 * Asks the server for this account's departures and handles each: pending ones like a departing row (also when the
 * file isn't syncing: the original is then hidden, as sync can't take it off); ended ones copied (unless left without a
 * copy) and hidden if the mission is still on the phone, and noted with their reason. While the file syncs
 * (`syncing`), a hidden mission with no departure any more and active again is shown again (rejoined); a file that
 * doesn't sync has its member rows frozen from before the departure, so there nothing is shown again (only the watch's
 * rules apply, once it syncs). Quiet when offline; returns the departures, null if it couldn't ask.
 */
export async function checkDepartures(db: AppDb, myPublicId: string, { syncing = false }: { syncing?: boolean } = {}): Promise<Departure[] | null> {
  const r = await myDepartures();
  if (!r.ok) return null;
  for (const d of r.value) {
    try {
      await handleListed(db, d, myPublicId);
    } catch (error) {
      console.error('[sharing] departure', error);
    }
  }
  if (!syncing) return r.value;
  const listed = r.value.map((d) => d.mission_id);
  const rejoined = await db.getAll<{ mission_id: string }>(
    `SELECT DISTINCT mission_id FROM ${Tables.missionMembers}
     WHERE public_id = ? AND state = 'active' AND mission_id NOT IN (SELECT value FROM json_each(?))
       AND (mission_id IN (SELECT mission_id FROM ${Tables.departedMissions})
         OR mission_id IN (SELECT mission_id FROM ${Tables.sharingNotices} WHERE departed_at = ''))`,
    [myPublicId, JSON.stringify(listed)],
  );
  if (rejoined.length > 0) await rejoinedIn(db, rejoined.map((m) => m.mission_id));
  return r.value;
}

/** Missions the account is active in again (rejoined): shown again, their pending leave token dropped, and their unknown-time notice settled. */
const rejoinedIn = (db: AppDb, missionIds: string[]) =>
  db.writeTransaction(async (tx) => {
    const now = Date.now();
    for (const missionId of missionIds) {
      await tx.execute(`DELETE FROM ${Tables.departedMissions} WHERE mission_id = ?`, [missionId]);
      await clearPendingIn(tx, missionId);
      await settleUnknownNoticeIn(tx, missionId, now);
    }
  });

/**
 * A mission that left sync without this phone seeing it go (a force remove, a leave or acknowledgement on the
 * account's other phone): noted with the server's reason, or the neutral line when it can't tell.
 */
async function noteGone(db: AppDb, missionId: string, name: string, myPublicId: string): Promise<void> {
  // Only a watch of a syncing file sees a mission go.
  const listed = await checkDepartures(db, myPublicId, { syncing: true });
  if (listed?.some((d) => d.mission_id === missionId)) return;
  await db.writeTransaction(async (tx) => {
    await clearPendingIn(tx, missionId);
    await addNoticeIn(tx, { missionId, missionName: name, reason: '', departedAt: '', now: Date.now() });
  });
}

type MemberRow = { mission_id: string; state: string; departure_reason: string; departure_token: string | null; is_owner: number; name: string | null };

const MINE_SQL = `
  SELECT mm.mission_id, mm.state, mm.departure_reason, mm.departure_token, mm.is_owner, m.name
  FROM ${Tables.missionMembers} mm LEFT JOIN ${Tables.missions} m ON m.id = mm.mission_id
  WHERE mm.public_id = ?`;

/**
 * While a file syncs: follows the user's own member rows. A row turning `departing` is copied (with the row's departure
 * token; a row without one yet is handled from the server's list of departures), noted and acknowledged;
 * a mission of someone else's that leaves sync unseen is noted; a hidden mission is shown again when its row turns
 * active, and its record dropped once sync no longer has it. Returns the stop.
 */
export function watchDepartures(db: AppDb, myPublicId: string): () => void {
  let previous: Map<string, MemberRow> | null = null;
  /** Names of shared missions seen, kept after their rows go. */
  const names = new Map<string, string>();
  /** Departures handled while watching: their going is no surprise. */
  const handled = new Set<string>();
  let chain = Promise.resolve();
  let stopped = false;

  const onRows = async (rows: MemberRow[]) => {
    if (stopped) return;
    const current = new Map(rows.map((r) => [r.mission_id, r]));
    for (const r of rows) if (r.name !== null) names.set(r.mission_id, r.name);
    for (const r of rows) {
      if (r.state === 'departing' && !handled.has(r.mission_id)) {
        handled.add(r.mission_id);
        if (r.departure_token) {
          const reason = r.departure_reason as Departure['reason'] | '';
          const gone: Gone = { missionId: r.mission_id, name: r.name ?? names.get(r.mission_id) ?? '', reason, departedAt: '', token: r.departure_token, keepCopy: true };
          await handlePending(db, gone, myPublicId);
        } else if ((await checkDepartures(db, myPublicId, { syncing: true })) === null) {
          // Couldn't ask: tried again on the row's next change (or the next check of departures).
          handled.delete(r.mission_id);
        }
      } else if (r.state === 'active' && previous !== null && previous.get(r.mission_id)?.state !== 'active') {
        // In again (rejoined): shown, and a later departure handled (and noted) anew.
        handled.delete(r.mission_id);
        await rejoinedIn(db, [r.mission_id]);
      }
    }
    if (previous !== null) {
      for (const [missionId, before] of previous) {
        if (current.has(missionId) || before.is_owner === 1 || handled.has(missionId)) continue;
        await noteGone(db, missionId, names.get(missionId) ?? '', myPublicId);
      }
    }
    previous = current;
    await db.execute(`DELETE FROM ${Tables.departedMissions} WHERE mission_id NOT IN (SELECT id FROM ${Tables.missions})`);
  };

  const sub: Subscription = db.watch<MemberRow>(MINE_SQL, [myPublicId], [MEMBERS_TABLE, Tables.missions]).subscribe({
    next: (rows) => {
      chain = chain.then(() => onRows(rows)).catch((error) => console.error('[sharing] departures', error));
    },
    error: (error) => console.error('[sharing] departures watch', error),
  });
  return () => {
    stopped = true;
    sub.unsubscribe();
  };
}

/**
 * The connector's answer to `422 mission_departing` (the account left the mission, e.g. on its other phone), inside the
 * upload's write: the departure copy (with the departure's token), made again so it holds this phone's queued edits (it
 * merges with any copy there), a notice (its time comes with the next check of departures) and the original hidden.
 * Force removed by the owner, or left without a copy: no copy (the queued edits go with the mission), and the notice
 * says which. Nothing when the mission is gone from the phone. Throws (the upload stays queued) when a copy is due but
 * the server sent no token.
 */
export async function departingInUpload(tx: AppDbTx, missionId: string, myPublicId: string, now: number, departing: MissionDeparting): Promise<void> {
  const name = await missionName(tx, missionId);
  if (name === null) return;
  const gone: Gone = { missionId, name, reason: departing.reason ?? '', departedAt: '', token: departing.token, keepCopy: departing.keepCopy };
  if (copies(gone)) await copyMissionIn(tx, missionId, { purpose: 'departure', token: departing.token ?? undefined, userPublicId: myPublicId, now });
  await noteIn(tx, gone, now);
  await hideIn(tx, missionId, '', now);
}

/** Answers to the server check that mean the session is no longer accepted: signed out, in effect. */
const SIGNED_OUT_CODES = ['not_authenticated', 'session_revoked', 'token_invalid'];

/** Answers to a leave that may not have reached the server, or that it may have applied: it can't be told whether it left. */
const NO_ANSWER_CODES = ['offline', 'unavailable', 'unknown'];

/** Leave's confirmation (Team, and a member's mission card): the title, the line, and the two ways to leave. */
export const leaveTitle = (mission: string) => `Leave ${mission}?`;
export const LEAVE_MESSAGE = "You won't see your team's changes any more.";
export const KEEP_A_COPY = 'Keep a copy';
export const LEAVE_WITHOUT_COPY = 'Leave without a copy';

/** What a failed leave says: what happened, and what to do next. */
export const leaveMessages = {
  notOnPhone: "That mission isn't on this phone any more, so there's nothing to leave.",
  signedOut: (name: string, copied = false) =>
    `You're signed out, so you're still in ${name}.${copied ? ' Your copy is kept on this phone.' : ''} Sign in, then tap Leave again.`,
  offline: (name: string) => `You're offline, so you're still in ${name}. Connect to the internet, then tap Leave again.`,
  unreachable: (name: string) => `Couldn't reach the server, so you're still in ${name}. Try Leave again in a moment.`,
  copyFailed: (name: string) => `Couldn't make the copy on this phone, so you're still in ${name}. Try Leave again.`,
  /** `nextStep`: the refusal's reason and what to do about it, as whole sentences (`refusalNextStep`). */
  refused: (name: string, nextStep: string, copied: boolean) =>
    `Leaving ${name} didn't work, so you're still in the shared mission.${copied ? ' Your copy is kept on this phone.' : ''} ${nextStep}`,
  noAnswer: (name: string, copied: boolean) =>
    `The connection dropped while leaving ${name}, so it may not have gone through.${copied ? ' Your copy is kept on this phone.' : ''} If ${name} is still on your Missions list, tap Leave again.`,
  notMember: (name: string, copied: boolean) =>
    `You're no longer in ${name}, so there was nothing to leave.${copied ? ' Your copy is kept on this phone.' : ''} ${name} is off your Missions list now; there's nothing else to do.`,
  /** Leave threw (a bug, or the file failed): it may have got as far as the server. */
  unexpected: (name: string) => `Something went wrong while leaving ${name}, so it may not have finished. If ${name} is still on your Missions list, tap Leave again.`,
};

export type LeaveChoice = { keepCopy: boolean };

const failed = (code: string, message: string) => ({ ok: false as const, error: { code, message } });

/** A server or connection message without its closing full stop, to go on with the next step. */
const reasonOf = (error: SharingError) => sharingMessage(error).trim().replace(/\.+$/, '');

/**
 * A refused leave's reason and next step, as whole sentences: a reason that says how to fix it (a callsign, a wait) ends
 * with "then tap Leave again"; the owner's refusal already says what to do instead; anything else is tried again later.
 */
export function refusalNextStep(error: SharingError): string {
  switch (error.code) {
    case 'callsign_required':
    case 'rate_limited':
      return `${reasonOf(error)}, then tap Leave again.`;
    case 'owner_cannot_leave':
      return `${reasonOf(error)}.`;
    default:
      return `${reasonOf(error)}. Try Leave again later.`;
  }
}

/**
 * The token for a Leave of the mission: the pending one (a leave that kept a copy and wasn't confirmed) while that copy
 * is still on the phone, so a retry refreshes it and matches what the server may have recorded; else a fresh one (a copy
 * the user deleted never blocks a retry).
 */
async function leaveToken(db: AppDb, missionId: string, myPublicId: string): Promise<string> {
  const pending = await db.getOptional<{ token: string }>(`SELECT token FROM ${Tables.pendingLeaves} WHERE id = ?`, [missionId]);
  if (pending && (await onPhone(db, await copyId('departure', myPublicId, missionId, pending.token)))) return pending.token;
  return newId();
}


/**
 * Leaves a mission, as the user chose: with a copy (keeping the name) or without one. Leaving needs the server, so it is
 * checked first (signed in, online, the session accepted) and nothing is copied when it can't be reached. Then a fresh
 * departure token is made (the copy's ids derive from it, and the server keeps it for the account's other phones; a
 * retry reuses the pending one, see `leaveToken`), the copy made with it if kept (the token then kept as pending), and
 * the server asked. On success the original is hidden until sync takes it off, with a notice kept dismissed (so the
 * departure, once listed, isn't shown as a leave on another phone). Not a member any more (`not_found`): hidden too. On
 * any failure a copy already made is kept, never deleted, and the message says so. Returns the copy's id, or null
 * without a copy.
 */
export async function leave(db: AppDb, missionId: string, myPublicId: string | null, { keepCopy }: LeaveChoice): Promise<SharingResult<string | null>> {
  const name = await missionName(db, missionId);
  if (name === null) return failed('not_found', leaveMessages.notOnPhone);
  if (!myPublicId) return failed('signed_out', leaveMessages.signedOut(name));
  const reached = await reachServer();
  if (!reached.ok) {
    const { code } = reached.error;
    if (code === 'offline') return failed(code, leaveMessages.offline(name));
    if (SIGNED_OUT_CODES.includes(code)) return failed('signed_out', leaveMessages.signedOut(name));
    return failed(code, leaveMessages.unreachable(name));
  }

  const token = await leaveToken(db, missionId, myPublicId);
  let copy: string | null = null;
  if (keepCopy) {
    try {
      copy = await db.writeTransaction(async (tx) => {
        const now = Date.now();
        const id = await copyMissionIn(tx, missionId, { purpose: 'departure', token, userPublicId: myPublicId, now });
        await clearPendingIn(tx, missionId);
        await tx.execute(`INSERT INTO ${Tables.pendingLeaves} (id, mission_id, token, created_at) VALUES (?, ?, ?, ?)`, [missionId, missionId, token, now]);
        return id;
      });
    } catch (error) {
      console.error('[sharing] leave: copy failed', error);
      return failed('copy_failed', leaveMessages.copyFailed(name));
    }
  }

  const r = await leaveMission(missionId, token, keepCopy);
  if (!r.ok) {
    const { code } = r.error;
    const copied = copy !== null;
    if (NO_ANSWER_CODES.includes(code)) return failed(code, leaveMessages.noAnswer(name, copied));
    if (SIGNED_OUT_CODES.includes(code)) return failed('signed_out', leaveMessages.signedOut(name, copied));
    if (code === 'not_found') {
      // Already gone (left or removed elsewhere): its departure, once listed, brings its own notice.
      await db.writeTransaction((tx) => hideIn(tx, missionId, '', Date.now()));
      return failed(code, leaveMessages.notMember(name, copied));
    }
    return failed(code, leaveMessages.refused(name, refusalNextStep(r.error), copied));
  }
  const now = Date.now();
  await db.writeTransaction(async (tx) => {
    await addNoticeIn(tx, { missionId, missionName: name, reason: noticeReason('left', keepCopy), departedAt: '', now, dismissed: true });
    await hideIn(tx, missionId, '', now);
  });
  return { ok: true, value: copy };
}
