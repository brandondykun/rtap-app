import type { Subscription } from 'rxjs';

import type { AppDb, AppDbTx } from '@/lib/db/app-db';
import type { CommandContext } from '@/lib/db/command-context';
import { Tables } from '@/lib/db/schema';

import { deleteMission } from '@/features/missions/commands';

import { ackDeparture, type Departure, leaveMission, myDepartures, type SharingError, type SharingResult } from './api';
import { copyId, copyMission, copyMissionIn } from './copy-mission';
import { addNoticeIn, type NoticeReason, settleUnknownNoticeIn } from './notices';

/**
 * Departures: a shared mission this account no longer has keeps a copy on every phone (copy, notice, then acknowledge),
 * and the original is hidden until sync takes it off. The copy is made every time (an upsert: rows deleted from it stay
 * deleted, edits to it are kept), never skipped because it's there: it may be from an earlier departure, before the
 * account rejoined and went on working in the mission. A crash between copy and acknowledgement repeats both.
 */

/** The synced member table's stored name: the view's name wouldn't wake a watch when sync writes rows. */
const MEMBERS_TABLE = `synced_${Tables.missionMembers}`;

const onPhone = async (db: AppDbTx, missionId: string) =>
  (await db.getOptional(`SELECT 1 FROM ${Tables.missions} WHERE id = ?`, [missionId])) !== null;

const missionName = async (db: AppDbTx, missionId: string) =>
  (await db.getOptional<{ name: string }>(`SELECT name FROM ${Tables.missions} WHERE id = ?`, [missionId]))?.name ?? null;

/** Hides a departed mission from the list until sync no longer has it (or it is active again). */
async function hideIn(tx: AppDbTx, missionId: string, departedAt: string, now: number): Promise<void> {
  if (await tx.getOptional(`SELECT 1 FROM ${Tables.departedMissions} WHERE mission_id = ?`, [missionId])) return;
  await tx.execute(`INSERT INTO ${Tables.departedMissions} (id, mission_id, departed_at, created_at) VALUES (?, ?, ?, ?)`, [missionId, missionId, departedAt, now]);
}

/** Leave couldn't make the copy, so it didn't leave. */
export const COPY_FAILED = "Couldn't copy the mission to this phone, so you haven't left it. Try again.";

type Gone = { missionId: string; name: string; reason: NoticeReason; departedAt: string };

/**
 * The phone's side of a departure, in one write: the copy (unless the owner deleted the mission from this phone), the
 * notice, and the original hidden. Nothing when the mission isn't on the phone.
 */
async function keepCopy(db: AppDb, gone: Gone, myPublicId: string): Promise<boolean> {
  const now = Date.now();
  return db.writeTransaction(async (tx) => {
    if (!(await onPhone(tx, gone.missionId))) return false;
    if (gone.reason !== 'force_removed') await copyMissionIn(tx, gone.missionId, { purpose: 'departure', userPublicId: myPublicId, now });
    await addNoticeIn(tx, { missionId: gone.missionId, missionName: gone.name, reason: gone.reason, departedAt: gone.departedAt, now });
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
    if (!(await keepCopy(db, gone, myPublicId))) return;
    const acked = await ackDeparture(gone.missionId);
    if (!acked.ok) console.warn('[sharing] departure not acknowledged yet', acked.error.code);
  });

/** A departure the server lists: pending ones handled, ended ones copied and hidden if still here, else noted. */
async function handleListed(db: AppDb, d: Departure, myPublicId: string): Promise<void> {
  const gone: Gone = { missionId: d.mission_id, name: d.mission_name, reason: d.reason, departedAt: d.departed_at };
  if (d.pending) return handlePending(db, gone, myPublicId);
  await once(d.mission_id, async () => {
    if (await keepCopy(db, gone, myPublicId)) return;
    await db.writeTransaction((tx) => addNoticeIn(tx, { missionId: d.mission_id, missionName: d.mission_name, reason: d.reason, departedAt: d.departed_at, now: Date.now() }));
  });
}

/**
 * Asks the server for this account's departures and handles each: pending ones like a departing row (also when the
 * file isn't syncing: the original is then hidden, as sync can't take it off); ended ones copied and hidden if the
 * mission is still on the phone, and noted with their reason. While the file syncs (`syncing`), a hidden mission with
 * no departure any more and active again is shown again (rejoined); a file that doesn't sync has its member rows frozen
 * from before the departure, so there nothing is shown again (only the watch's rules apply, once it syncs). Quiet when
 * offline; returns the departures, null if it couldn't ask.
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

/** Missions the account is active in again (rejoined): shown again, and their unknown-time notice settled. */
const rejoinedIn = (db: AppDb, missionIds: string[]) =>
  db.writeTransaction(async (tx) => {
    const now = Date.now();
    for (const missionId of missionIds) {
      await tx.execute(`DELETE FROM ${Tables.departedMissions} WHERE mission_id = ?`, [missionId]);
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
  await db.writeTransaction((tx) => addNoticeIn(tx, { missionId, missionName: name, reason: '', departedAt: '', now: Date.now() }));
}

type MemberRow = { mission_id: string; state: string; departure_reason: string; is_owner: number; name: string | null };

const MINE_SQL = `
  SELECT mm.mission_id, mm.state, mm.departure_reason, mm.is_owner, m.name
  FROM ${Tables.missionMembers} mm LEFT JOIN ${Tables.missions} m ON m.id = mm.mission_id
  WHERE mm.public_id = ?`;

/**
 * While a file syncs: follows the user's own member rows. A row turning `departing` is copied, noted and acknowledged;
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
        const gone: Gone = { missionId: r.mission_id, name: r.name ?? names.get(r.mission_id) ?? '', reason: r.departure_reason as NoticeReason, departedAt: '' };
        await handlePending(db, gone, myPublicId);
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
 * upload's write: the departure copy, made again so it holds this phone's queued edits (it merges with any copy there),
 * a notice (its time comes with the next check of departures) and the original hidden. Force removed by the owner:
 * no copy (the queued edits go with the mission). Nothing when the mission is gone from the phone.
 */
export async function departingInUpload(tx: AppDbTx, missionId: string, myPublicId: string, now: number, reason: NoticeReason | null): Promise<void> {
  const name = await missionName(tx, missionId);
  if (name === null) return;
  if (reason !== 'force_removed') await copyMissionIn(tx, missionId, { purpose: 'departure', userPublicId: myPublicId, now });
  await addNoticeIn(tx, { missionId, missionName: name, reason: reason ?? '', departedAt: '', now });
  await hideIn(tx, missionId, '', now);
}

/**
 * A leave the server refused while the account is still a member: it answered with an error, other than `not_found`
 * (no longer a member: the copy is then the departure's copy, kept) or `unknown` (an answer it couldn't read). No
 * answer (offline, unavailable, rate limited) may still have left.
 */
const stillMember = (error: SharingError) => !['offline', 'unavailable', 'rate_limited', 'not_found', 'unknown'].includes(error.code);

/** Added to a failed leave's error when its copy stays. */
export const COPY_KEPT = 'A copy is kept on this phone.';

/** Leave's confirmation (Team, and a member's mission card). */
export const leaveCopy = (mission: string) => `Leave ${mission}? Your copy is kept on this phone.`;

/**
 * Leaves a mission: copies it (keeping its name), then asks the server. On success the original is hidden until sync
 * takes it off, with a notice kept dismissed (so the departure, once listed, isn't shown as a leave on another phone).
 * Refused while still a member, a copy this call made is deleted again; on any other failure (no answer: it may have
 * left) the copy stays and the error says so. With no copy (it couldn't be made) the server isn't asked. Returns the
 * copy's id.
 */
export async function leave(ctx: CommandContext, missionId: string, myPublicId: string): Promise<SharingResult<string>> {
  const { db } = ctx;
  const name = await missionName(db, missionId);
  let copy: string;
  let copyWasThere: boolean;
  try {
    if (name === null) throw new Error(`No mission ${missionId} to leave`);
    copyWasThere = await onPhone(db, await copyId('departure', myPublicId, missionId));
    copy = await copyMission(db, missionId, { purpose: 'departure', userPublicId: myPublicId, now: Date.now() });
  } catch (error) {
    console.error('[sharing] leave: copy failed', error);
    return { ok: false, error: { code: 'copy_failed', message: COPY_FAILED } };
  }
  const r = await leaveMission(missionId);
  if (!r.ok) {
    if (!copyWasThere && stillMember(r.error)) {
      // Still in the mission: the copy would only be a second card (and a new mission to upload). Deleted the normal
      // way, so its queued creates are followed by their deletes.
      const dropped = await deleteMission(ctx, copy);
      if (dropped.ok) return r;
      console.error('[sharing] leave: copy not deleted', dropped.error);
    }
    return { ok: false, error: { ...r.error, message: `${r.error.message} ${COPY_KEPT}` } };
  }
  const now = Date.now();
  await db.writeTransaction(async (tx) => {
    await addNoticeIn(tx, { missionId, missionName: name, reason: 'left', departedAt: '', now, dismissed: true });
    await hideIn(tx, missionId, '', now);
  });
  return { ok: true, value: copy };
}
