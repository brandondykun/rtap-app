import type { Subscription } from 'rxjs';

import type { AppDb, AppDbTx } from '@/lib/db/app-db';
import { newId } from '@/lib/db/new-id';
import { Tables } from '@/lib/db/schema';
import type { MissionDeparting } from '@/lib/sync/connector';

import { ackDeparture, type Departure, keepOnDevice, leaveMission, myDepartures, reachServer, type SharingResult } from './api';
import { copyMadeHere, copyMissionIn, pruneCopyIds } from './copy-mission';
import { leaveMessages, refusalNextStep } from './messages';
import type { NoticeReason } from './notices';
import { onPhoneSince } from './account-on-phone';
import { addNotice, addNoticeIn, noticeReason, settleUnknownNoticeIn } from './notices';

/**
 * Departures: a shared mission this account no longer has keeps a copy on every phone (copy, notice, then acknowledge),
 * and the original is hidden until sync takes it off. No copy when the owner force removed the account, or the user
 * left without one (on any of the account's phones). A leave keeps its copy on the device it was made on only (synced
 * from there with a subscription): the account's other devices make none, unless they hold edits not yet uploaded. Each departure has its token (the server's, or the leaving
 * phone's): each device makes its own copy per departure, under its own fresh ids, and records it by the token
 * (`copyMadeHere`), and every departure gets a fresh copy (a copy deleted after an earlier one never blocks it). The
 * copy is upserted (rows deleted from it stay deleted, edits to it are kept), so a crash between copy and
 * acknowledgement repeats both harmlessly.
 * A mission taken off the server (`not_covered`, `kept_on_device`) is the exception: its departure stays listed and its
 * row syncs for 30 days, so each device handles it once (its token kept with the hidden original), and a copy the
 * user deleted isn't made again.
 */

/** The synced member table's stored name: the view's name wouldn't wake a watch when sync writes rows. */
const MEMBERS_TABLE = `synced_${Tables.missionMembers}`;

const onPhone = async (db: AppDbTx, missionId: string) =>
  (await db.getOptional(`SELECT 1 FROM ${Tables.missions} WHERE id = ?`, [missionId])) !== null;

/** Whether this device's copy of the mission for the departure with this token is on it. */
const copyOnPhone = async (db: AppDbTx, missionId: string, token: string) => {
  const copy = await copyMadeHere(db, 'departure', missionId, token);
  return copy !== null && (await onPhone(db, copy));
};

/** Drops the mission's pending leave token (see `leaveToken`). */
const clearPendingIn = (tx: AppDbTx, missionId: string) => tx.execute(`DELETE FROM ${Tables.pendingLeaves} WHERE id = ?`, [missionId]);

const missionName = async (db: AppDbTx, missionId: string) =>
  (await db.getOptional<{ name: string }>(`SELECT name FROM ${Tables.missions} WHERE id = ?`, [missionId]))?.name ?? null;

/**
 * Hides a departed mission from the list until sync no longer has it (or it is active again). Its pending leave token
 * goes too: that leave is over (left, or overtaken by a removal), and a later leave after a rejoin needs a fresh copy.
 * Unless `keepPending`: a leave answered `not_found` may be its own earlier try, whose departure is still to be noted.
 */
async function hideIn(
  tx: AppDbTx,
  missionId: string,
  departedAt: string,
  now: number,
  { keepPending = false, copyId = null, token = null }: { keepPending?: boolean; copyId?: string | null; token?: string | null } = {},
): Promise<void> {
  if (!keepPending) await clearPendingIn(tx, missionId);
  if (await tx.getOptional(`SELECT 1 FROM ${Tables.departedMissions} WHERE mission_id = ?`, [missionId])) {
    if (copyId) await tx.execute(`UPDATE ${Tables.departedMissions} SET copy_id = ? WHERE mission_id = ?`, [copyId, missionId]);
    if (token) await tx.execute(`UPDATE ${Tables.departedMissions} SET token = ? WHERE mission_id = ?`, [token, missionId]);
    return;
  }
  await tx.execute(`INSERT INTO ${Tables.departedMissions} (id, mission_id, departed_at, created_at, copy_id, token) VALUES (?, ?, ?, ?, ?, ?)`, [
    missionId,
    missionId,
    departedAt,
    now,
    copyId,
    token,
  ]);
}

/** Reasons the server keeps a departure listed, and its row syncing, for 30 days: the account's every device copies it. */
const COPY_WINDOW_REASONS: readonly string[] = ['not_covered', 'kept_on_device'];

/**
 * Whether this departure was handled on this device already, for a reason whose departure stays listed (its copy made,
 * noted, and the original hidden with its token): handling it again would add its notice again and bring back a copy
 * the user deleted.
 */
const handledHereIn = async (tx: AppDbTx, gone: Gone) =>
  COPY_WINDOW_REASONS.includes(gone.reason) &&
  gone.token !== null &&
  (await tx.getOptional(`SELECT 1 FROM ${Tables.departedMissions} WHERE mission_id = ? AND token = ?`, [gone.missionId, gone.token])) !== null;

/** Whether the account owns the mission, by its own member row (false when it has none). */
const ownsIn = async (db: AppDbTx, missionId: string, myPublicId: string) =>
  (await db.getOptional<{ is_owner: number }>(`SELECT is_owner FROM ${Tables.missionMembers} WHERE mission_id = ? AND public_id = ?`, [missionId, myPublicId]))?.is_owner === 1;

/**
 * A departure: its mission, why ('' when not known), its time ('' when not known), its token, whether a copy is kept,
 * and whether the account owns the mission (a mission nobody paid for tells its owner and members apart).
 */
type Gone = { missionId: string; name: string; reason: Departure['reason'] | ''; departedAt: string; token: string | null; keepCopy: boolean; isOwner: boolean };

/** Whether a departure leaves a copy: not when force removed, nor when the user left without one. */
const copies = (gone: Pick<Gone, 'reason' | 'keepCopy'>) => gone.reason !== 'force_removed' && gone.keepCopy;

/** Whether the departure is a leave this phone made: its token is the mission's pending leave token. */
const leftHereIn = async (tx: AppDbTx, gone: Gone) =>
  gone.token !== null && (await tx.getOptional(`SELECT 1 FROM ${Tables.pendingLeaves} WHERE id = ? AND token = ?`, [gone.missionId, gone.token])) !== null;

/**
 * Whether this device makes the departure's copy: as `copies` says, except a leave made on the account's other device,
 * whose copy is that device's (synced to every device with a subscription, see `syncLeaveCopy`; on that device only
 * without). Edits still waiting to upload here are kept all the same (`departingInUpload`).
 */
const copiesHereIn = async (tx: AppDbTx, gone: Gone) => copies(gone) && (gone.reason !== 'left' || (await leftHereIn(tx, gone)));

/**
 * The departure's notice, inside a write. A leave this phone made whose answer it never heard (or heard after an upload
 * did) says the user left, not "on another phone". The mission's pending leave token goes: that leave is over.
 */
async function noteIn(tx: AppDbTx, gone: Gone, now: number, { here = true }: { here?: boolean } = {}): Promise<void> {
  let reason: NoticeReason = (await leftHereIn(tx, gone))
    ? gone.keepCopy
      ? 'left_here'
      : 'left_here_no_copy'
    : noticeReason(gone.reason || null, gone.keepCopy, gone.isOwner);
  // No copy was made on this phone: the line mustn't say one is kept here.
  if (!here && reason === 'removed') reason = 'removed_not_here';
  if (!here && reason === 'mission_deleted') reason = 'mission_deleted_not_here';
  if (!here && (reason === 'not_covered' || reason === 'not_covered_member' || reason === 'kept_on_device')) reason = '';
  await clearPendingIn(tx, gone.missionId);
  // A leave on the account's other phone: the person did it, so Missions doesn't tell them (kept, dismissed, so it isn't
  // added again; the open map still learns why it went).
  const elsewhere = reason === 'left' || reason === 'left_no_copy';
  await addNoticeIn(tx, { missionId: gone.missionId, missionName: gone.name, reason, departedAt: gone.departedAt, now, dismissed: elsewhere });
}

/**
 * The phone's side of a departure, in one write: the copy (made with the departure's token; none when `copies` says
 * so), the notice, and the original hidden with the token. Nothing when the mission isn't on the phone (`not_here`),
 * or the departure was handled here already and stays listed (`already`, see `handledHereIn`). Throws for a copy with
 * no token.
 */
async function depart(db: AppDb, gone: Gone, myPublicId: string): Promise<'done' | 'already' | 'not_here'> {
  const now = Date.now();
  return db.writeTransaction(async (tx) => {
    if (!(await onPhone(tx, gone.missionId))) return 'not_here';
    if (await handledHereIn(tx, gone)) return 'already';
    const copyId = (await copiesHereIn(tx, gone))
      ? await copyMissionIn(tx, gone.missionId, { purpose: 'departure', token: gone.token ?? undefined, userPublicId: myPublicId, now })
      : null;
    await noteIn(tx, gone, now);
    await hideIn(tx, gone.missionId, gone.departedAt, now, { copyId, token: gone.token });
    return 'done';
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

/**
 * A pending departure: copy, notice, then acknowledge (sync then takes the mission off). Not on the phone: left for one
 * that has it. Handled here already (a mission taken off the server, still listed): nothing, as its acknowledgement
 * changes nothing on the server.
 */
const handlePending = (db: AppDb, gone: Gone, myPublicId: string) =>
  once(gone.missionId, async () => {
    if ((await depart(db, gone, myPublicId)) !== 'done') return;
    const acked = await ackDeparture(gone.missionId);
    if (!acked.ok) console.warn('[sharing] departure not acknowledged yet', acked.error.code);
  });

/** A departure the server lists: pending ones handled, ended ones copied (if kept) and hidden if still here, else noted. */
async function handleListed(db: AppDb, d: Departure, myPublicId: string, hadHere = false): Promise<void> {
  const isOwner = await ownsIn(db, d.mission_id, myPublicId);
  const gone: Gone = { missionId: d.mission_id, name: d.mission_name, reason: d.reason, departedAt: d.departed_at, token: d.token, keepCopy: d.keep_copy, isOwner };
  if (d.pending) return handlePending(db, gone, myPublicId);
  await once(d.mission_id, async () => {
    if ((await depart(db, gone, myPublicId)) !== 'not_here') return;
    // Not on the phone. From before this account's file was here: the phone never had it, so there's nothing to tell.
    // Since then: it went from this phone without a copy being made here, so the notice doesn't claim one.
    // (`hadHere`: the phone was seen to have it, so it is told whenever it went.)
    const since = await onPhoneSince(db);
    const at = Date.parse(gone.departedAt);
    if (!hadHere && Number.isFinite(at) && at < since) return;
    // A copy kept on the account's other device is that device's own (personal, under its own ids): none to offer here.
    await db.writeTransaction((tx) => noteIn(tx, gone, Date.now(), { here: false }));
  });
}

/**
 * Asks the server for this account's departures and handles each: pending ones like a departing row (also when the
 * file isn't syncing: the original is then hidden, as sync can't take it off); ended ones copied (unless left without a
 * copy) and hidden if the mission is still on the phone, and noted with their reason. While the file syncs
 * (`syncing`), a hidden mission with no departure any more and active again is shown again (rejoined); a file that
 * doesn't sync has its member rows frozen from before the departure, so there nothing is shown again (only the watch's
 * rules apply, once it syncs). A listed departure of a mission no longer on the phone is noted only if it went after
 * this account's file was first checked here, or the caller saw the phone have it (`hadHere`, its mission id): else
 * the phone never had it. Quiet when offline; returns the departures, null if it couldn't ask.
 */
export async function checkDepartures(
  db: AppDb,
  myPublicId: string,
  { syncing = false, hadHere }: { syncing?: boolean; hadHere?: string } = {},
): Promise<Departure[] | null> {
  const r = await myDepartures();
  if (!r.ok) return null;
  for (const d of r.value) {
    try {
      await handleListed(db, d, myPublicId, d.mission_id === hadHere);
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
         OR mission_id IN (SELECT mission_id FROM ${Tables.sharingNotices} WHERE departed_at = '' AND reason NOT LIKE 'callsign_%'))`,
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
  // The phone had it (it was watched going): its departure gets a notice whenever it was.
  const listed = await checkDepartures(db, myPublicId, { syncing: true, hadHere: missionId });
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
  /** Departures handled while watching, as `<mission>:<token>` (`<mission>:` before the row has its token). */
  const handled = new Set<string>();
  /** Missions whose departure was handled while watching: their going is no surprise. */
  const departed = new Set<string>();
  const keyOf = (missionId: string, token: string | null) => `${missionId}:${token ?? ''}`;
  const forget = (missionId: string) => {
    departed.delete(missionId);
    for (const key of handled) if (key.startsWith(`${missionId}:`)) handled.delete(key);
  };
  let chain = Promise.resolve();
  let stopped = false;

  const onRows = async (rows: MemberRow[]) => {
    if (stopped) return;
    const current = new Map(rows.map((r) => [r.mission_id, r]));
    for (const r of rows) if (r.name !== null) names.set(r.mission_id, r.name);
    for (const r of rows) {
      const key = keyOf(r.mission_id, r.departure_token);
      if (r.state === 'departing' && !handled.has(key)) {
        // Keyed by token: a second departure (rejoined and removed again unseen) is handled too.
        handled.add(key);
        departed.add(r.mission_id);
        if (r.departure_token) {
          const reason = r.departure_reason as Departure['reason'] | '';
          const gone: Gone = {
            missionId: r.mission_id,
            name: r.name ?? names.get(r.mission_id) ?? '',
            reason,
            departedAt: '',
            token: r.departure_token,
            keepCopy: true,
            isOwner: r.is_owner === 1,
          };
          await handlePending(db, gone, myPublicId);
        } else {
          const listed = await checkDepartures(db, myPublicId, { syncing: true, hadHere: r.mission_id });
          if (listed === null) {
            // Couldn't ask: tried again on the row's next change (or the next check of departures).
            handled.delete(key);
          } else {
            // Handled with the listed token: the row taking that token later is the same departure.
            for (const d of listed) if (d.mission_id === r.mission_id && d.token) handled.add(keyOf(d.mission_id, d.token));
          }
        }
      } else if (r.state === 'active' && previous !== null && previous.get(r.mission_id)?.state !== 'active') {
        // In again (rejoined): shown, and a later departure handled (and noted) anew.
        forget(r.mission_id);
        await rejoinedIn(db, [r.mission_id]);
      }
    }
    if (previous !== null) {
      for (const [missionId, before] of previous) {
        if (current.has(missionId) || before.is_owner === 1 || departed.has(missionId)) continue;
        await noteGone(db, missionId, names.get(missionId) ?? '', myPublicId);
      }
    }
    previous = current;
    await db.execute(`DELETE FROM ${Tables.departedMissions} WHERE mission_id NOT IN (SELECT id FROM ${Tables.missions})`);
    await pruneCopyIds(db);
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
 * says which. Nothing when the mission is gone from the phone. A mission taken off the server whose departure was
 * handled here already: only its copy is made again, and only if the user still has it. Throws (the upload stays
 * queued) when a copy is due but the server sent no token.
 */
export async function departingInUpload(tx: AppDbTx, missionId: string, myPublicId: string, now: number, departing: MissionDeparting): Promise<void> {
  const name = await missionName(tx, missionId);
  if (name === null) return;
  const isOwner = await ownsIn(tx, missionId, myPublicId);
  const gone: Gone = { missionId, name, reason: departing.reason ?? '', departedAt: '', token: departing.token, keepCopy: departing.keepCopy, isOwner };
  if (await handledHereIn(tx, gone)) {
    // A mission taken off the server, its departure handled here already (copied, noted, hidden): its notice isn't
    // added again, and the queued edits go into its copy only while the user still has it (a deleted copy stays deleted),
    // and only when it is the copy this device recorded for the token (one made before copies were recorded, or for
    // another departure, isn't): the edits never land in a second copy the hidden original doesn't name.
    const kept = await tx.getOptional<{ copy_id: string | null }>(`SELECT copy_id FROM ${Tables.departedMissions} WHERE mission_id = ?`, [missionId]);
    const recorded = departing.token !== null ? await copyMadeHere(tx, 'departure', missionId, departing.token) : null;
    if (kept?.copy_id && recorded === kept.copy_id && (await onPhone(tx, kept.copy_id))) {
      await copyMissionIn(tx, missionId, { purpose: 'departure', token: departing.token ?? undefined, userPublicId: myPublicId, now });
    }
    return;
  }
  const copy = copies(gone) ? await copyMissionIn(tx, missionId, { purpose: 'departure', token: departing.token ?? undefined, userPublicId: myPublicId, now }) : null;
  await noteIn(tx, gone, now);
  await hideIn(tx, missionId, '', now, { copyId: copy, token: departing.token });
}

/** Answers to the server check that mean the session is no longer accepted: signed out, in effect. */
const SIGNED_OUT_CODES = ['not_authenticated', 'session_revoked', 'token_invalid'];

/** Answers to a leave that may not have reached the server, or that it may have applied: it can't be told whether it left. */
const NO_ANSWER_CODES = ['offline'];

/** Answers from a server that had a problem of its own (5xx): it may have applied the leave, or not. */
const SERVER_ERROR_CODES = ['unavailable', 'unknown'];

/** Whether the mission is hidden after a departure (sync hasn't taken it off yet): there's nothing left to leave. */
const hidden = async (db: AppDb, missionId: string) =>
  (await db.getOptional(`SELECT 1 FROM ${Tables.departedMissions} WHERE mission_id = ?`, [missionId])) !== null;

export type LeaveChoice = { keepCopy: boolean };

const failed = (code: string, message: string) => ({ ok: false as const, error: { code, message } });

/**
 * The token for a Leave of the mission, and whether a copy was made with it: the pending one (a leave not confirmed
 * yet), so a retry matches what the server may have recorded and its departure is known as this phone's, while its
 * copy is still on the phone or no copy was ever made with it; else a fresh one (a copy the user deleted never blocks
 * a retry).
 */
async function leaveToken(db: AppDb, missionId: string): Promise<{ token: string; copied: boolean }> {
  const pending = await db.getOptional<{ token: string; copied: number | null }>(`SELECT token, copied FROM ${Tables.pendingLeaves} WHERE id = ?`, [missionId]);
  if (pending && (pending.copied === 0 || (await copyOnPhone(db, missionId, pending.token)))) {
    return { token: pending.token, copied: pending.copied !== 0 };
  }
  return { token: newId(), copied: false };
}

/**
 * Leaves a mission, as the user chose: with a copy (keeping the name) or without one. A mission hidden after a departure
 * is gone (`not_found`, nothing to leave). Leaving needs the server, so it is checked first (signed in, online, the
 * session and account accepted) and nothing is copied when it can't be reached or refuses. Then a fresh departure token
 * is made (this device's copy is recorded by it, and the server keeps it for the account's other phones; a retry reuses the
 * pending one, see `leaveToken`) and kept as pending (so its departure, if heard of before the answer, is noted as this
 * phone's leave), the copy made with it if kept, and the server asked. On success the original is hidden until sync
 * takes it off, with a notice kept dismissed (so the departure, once listed, isn't shown as a leave on another phone).
 * Not a member any more (`not_found`): hidden too. On any failure a copy already made is kept, never deleted, and the
 * message says so. Returns the copy's id, or null without a copy.
 */
export async function leave(db: AppDb, missionId: string, myPublicId: string | null, { keepCopy }: LeaveChoice): Promise<SharingResult<string | null>> {
  const name = await missionName(db, missionId);
  // Hidden after a departure (e.g. a leave answered not_found): gone, so another tap never makes another copy.
  if (name === null || (await hidden(db, missionId))) return failed('not_found', leaveMessages.notOnPhone);
  if (!myPublicId) return failed('signed_out', leaveMessages.signedOut(name));
  const reached = await reachServer();
  if (!reached.ok) {
    const { code } = reached.error;
    if (code === 'offline') return failed(code, leaveMessages.offline(name));
    if (SIGNED_OUT_CODES.includes(code)) return failed('signed_out', leaveMessages.signedOut(name));
    if (SERVER_ERROR_CODES.includes(code)) return failed(code, leaveMessages.unreachable(name));
    // Refused (account disabled, rate limited…): why, and what to do.
    return failed(code, leaveMessages.stillIn(name, refusalNextStep(reached.error)));
  }

  const pending = await leaveToken(db, missionId);
  const { token } = pending;
  /**
   * The token kept as pending (dropped when the leave is over), so its departure, once heard of, is known as this
   * phone's; with whether a copy was ever made with it (a retry without a copy doesn't forget an earlier one).
   */
  const keepPendingIn = async (tx: AppDbTx, now: number) => {
    await clearPendingIn(tx, missionId);
    await tx.execute(`INSERT INTO ${Tables.pendingLeaves} (id, mission_id, token, copied, created_at) VALUES (?, ?, ?, ?, ?)`, [
      missionId,
      missionId,
      token,
      pending.copied || keepCopy ? 1 : 0,
      now,
    ]);
  };
  let copy: string | null = null;
  if (keepCopy) {
    try {
      copy = await db.writeTransaction(async (tx) => {
        const now = Date.now();
        const id = await copyMissionIn(tx, missionId, { purpose: 'departure', token, userPublicId: myPublicId, now });
        await keepPendingIn(tx, now);
        return id;
      });
    } catch (error) {
      console.error('[sharing] leave: copy failed', error);
      return failed('copy_failed', leaveMessages.copyFailed(name));
    }
  } else {
    // Without it only a notice's wording suffers: the leave goes ahead.
    await db.writeTransaction((tx) => keepPendingIn(tx, Date.now())).catch((error) => console.warn('[sharing] leave: pending token not kept', error));
  }

  const r = await leaveMission(missionId, token, keepCopy);
  if (!r.ok) {
    const { code } = r.error;
    // A copy made by this try, or by an earlier one with the same token (kept, e.g. after no answer), is on the phone.
    const copied = copy !== null || (await copyOnPhone(db, missionId, token));
    if (NO_ANSWER_CODES.includes(code)) return failed(code, leaveMessages.noAnswer(name, copied));
    if (SERVER_ERROR_CODES.includes(code)) return failed(code, leaveMessages.serverError(name, copied));
    if (SIGNED_OUT_CODES.includes(code)) return failed('signed_out', leaveMessages.signedOut(name, copied));
    if (code === 'not_found') {
      // Already gone (left or removed elsewhere, or by this leave's earlier try that got no answer): its departure, once
      // listed, brings its own notice. The pending token stays, so a departure made with it reads as this phone's leave.
      await db.writeTransaction((tx) => hideIn(tx, missionId, '', Date.now(), { keepPending: true }));
      return failed(code, leaveMessages.notMember(name, copied));
    }
    return failed(code, leaveMessages.refused(name, refusalNextStep(r.error), copied));
  }
  const now = Date.now();
  await db.writeTransaction(async (tx) => {
    await addNoticeIn(tx, { missionId, missionName: name, reason: noticeReason('left', keepCopy), departedAt: '', now, dismissed: true });
    await hideIn(tx, missionId, '', now, { copyId: copy });
  });
  return { ok: true, value: copy };
}

/**
 * Keep on this device only, tapped here: the server takes the account's sync-only mission off at once, making the
 * owner's row departing (`kept_on_device`), so every device copies it. The user did it here, so this device's notice is
 * added already dismissed (kept with an unknown time; the departure, whenever handled here, takes it over and it stays
 * dismissed), then departures are checked at once so the copy replaces the original now, not at the next sync (offline
 * then: the departing row does it once it syncs). Refused: nothing changes here, and the refusal is passed on.
 */
export async function keepOnThisDevice(db: AppDb, missionId: string, myPublicId: string): Promise<SharingResult<null>> {
  const name = (await missionName(db, missionId)) ?? '';
  const r = await keepOnDevice(missionId);
  if (!r.ok) return r;
  await addNotice(db, { missionId, missionName: name, reason: 'kept_on_device', departedAt: '', now: Date.now(), dismissed: true });
  await checkDepartures(db, myPublicId, { syncing: true }).catch((error) => console.warn('[sharing] keep on device: departures not checked', error));
  return r;
}
