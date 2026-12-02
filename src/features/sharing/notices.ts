import { map, type Observable } from 'rxjs';

import type { AppDb, AppDbTx } from '@/lib/db/app-db';
import { newId } from '@/lib/db/new-id';
import { Tables } from '@/lib/db/schema';

import type { Departure } from './api';
import { noticeLine } from './messages';

/**
 * Notices at the top of Missions: a shared mission this phone no longer has, and why. Kept in the file's local
 * `sharing_notices` until dismissed (and after, so none is added again). One per mission and departure time; a notice
 * added before the time is known (`departedAt` '') takes the time once a check of departures finds it.
 */

/**
 * Why a mission went: a departure reason, `left_no_copy` (left on another phone, no copy kept), `left_here` /
 * `left_here_no_copy` (left on this phone, the answer never heard: it went through), `removed_not_here` /
 * `mission_deleted_not_here` (the mission had already gone from this phone, so no copy was made here), `not_covered`
 * (the owner's mission taken off the server, nothing paying for it) / `not_covered_member` (the same mission, to a
 * member), `kept_on_device` (its owner kept it on one device only), or '' when the phone can't tell.
 */
export type NoticeReason =
  | Departure['reason']
  | 'left_no_copy'
  | 'left_here'
  | 'left_here_no_copy'
  | 'removed_not_here'
  | 'mission_deleted_not_here'
  | 'not_covered'
  | 'not_covered_member'
  | 'kept_on_device'
  | 'callsign_numbered'
  | 'callsign_kept'
  | '';

/** A departure's notice reason: a leave without a copy says so, and a mission nobody paid for says whose it was (`isOwner`). */
export function noticeReason(reason: Departure['reason'] | null, keepCopy: boolean, isOwner = false): NoticeReason {
  if (reason === 'left' && !keepCopy) return 'left_no_copy';
  if (reason === 'not_covered' && !isOwner) return 'not_covered_member';
  return reason ?? '';
}

export type Notice = { id: string; missionId: string; missionName: string; reason: NoticeReason; departedAt: string; text: string };

const isCallsignReason = (reason: NoticeReason) => reason === 'callsign_numbered' || reason === 'callsign_kept';

export type NewNotice = {
  missionId: string;
  missionName: string;
  reason: NoticeReason;
  /** The server's departure time (ISO), '' when not known yet. */
  departedAt: string;
  now: number;
  /** Added already dismissed: kept only so it isn't added again (the user left on this phone, and knows). */
  dismissed?: boolean;
  /** A callsign notice: the callsign shown in the mission, and the account's own. */
  callsign?: string;
  /** A departure copy made on another phone (this one no longer had the mission): its id, to open once it syncs here. */
  copyId?: string | null;
  otherCallsign?: string;
};

/** A notice's line (the copy is in `messages`). */
export function noticeText({ missionName, reason, callsign = '', otherCallsign = '' }: { missionName: string; reason: NoticeReason; callsign?: string; otherCallsign?: string }): string {
  return noticeLine(reason, missionName, callsign, otherCallsign);
}

type Row = { id: string; mission_id: string; mission_name: string; reason: string; departed_at: string; dismissed_at: number | null; callsign: string | null; other_callsign: string | null };

const find = (tx: AppDbTx, missionId: string, departedAt: string) =>
  tx.getOptional<Row>(`SELECT * FROM ${Tables.sharingNotices} WHERE mission_id = ? AND departed_at = ? AND reason NOT LIKE 'callsign_%'`, [missionId, departedAt]);

/**
 * Adds a notice inside a write the caller holds, unless it's there already. With a known time, a notice for the
 * mission whose time wasn't known yet becomes this one (dismissed if either was); with none, the mission's own
 * unknown-time notice only takes a reason it lacked, and is dismissed if this one is (the user left on this phone).
 */
export async function addNoticeIn(tx: AppDbTx, n: NewNotice): Promise<void> {
  const dismissedAt = n.dismissed ? n.now : null;
  if (isCallsignReason(n.reason)) {
    // A callsign notice is its own: one per mission, kind and callsign (kept once dismissed), apart from departures.
    const callsign = n.callsign ?? '';
    const seen = await tx.getOptional<Row>(`SELECT * FROM ${Tables.sharingNotices} WHERE mission_id = ? AND reason = ? AND callsign = ?`, [n.missionId, n.reason, callsign]);
    if (seen) return;
    await tx.execute(
      `INSERT INTO ${Tables.sharingNotices} (id, mission_id, mission_name, reason, departed_at, created_at, dismissed_at, callsign, other_callsign) VALUES (?, ?, ?, ?, '', ?, ?, ?, ?)`,
      [newId(), n.missionId, n.missionName, n.reason, n.now, dismissedAt, callsign, n.otherCallsign ?? ''],
    );
    return;
  }
  const unknown = await find(tx, n.missionId, '');
  if (n.departedAt === '') {
    if (unknown) {
      if (unknown.reason === '' && n.reason !== '') await tx.execute(`UPDATE ${Tables.sharingNotices} SET reason = ? WHERE id = ?`, [n.reason, unknown.id]);
      if (dismissedAt !== null) await tx.execute(`UPDATE ${Tables.sharingNotices} SET dismissed_at = COALESCE(dismissed_at, ?) WHERE id = ?`, [dismissedAt, unknown.id]);
      return;
    }
  } else {
    const known = await find(tx, n.missionId, n.departedAt);
    if (known) {
      if (unknown) {
        // The same departure, noted before its time was known: one notice, dismissed if either was.
        await tx.execute(`UPDATE ${Tables.sharingNotices} SET dismissed_at = COALESCE(dismissed_at, ?) WHERE id = ?`, [unknown.dismissed_at, known.id]);
        await tx.execute(`DELETE FROM ${Tables.sharingNotices} WHERE id = ?`, [unknown.id]);
      }
      return;
    }
    if (unknown) {
      await tx.execute(
        `UPDATE ${Tables.sharingNotices} SET departed_at = ?, reason = ?, mission_name = ?, dismissed_at = COALESCE(dismissed_at, ?), copy_id = COALESCE(copy_id, ?) WHERE id = ?`,
        [n.departedAt, n.reason, n.missionName, dismissedAt, n.copyId ?? null, unknown.id],
      );
      return;
    }
  }
  await tx.execute(
    `INSERT INTO ${Tables.sharingNotices} (id, mission_id, mission_name, reason, departed_at, created_at, dismissed_at, copy_id) VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
    [newId(), n.missionId, n.missionName, n.reason, n.departedAt, n.now, dismissedAt, n.copyId ?? null],
  );
}

/**
 * The account is in the mission again (rejoined): its notice whose time was never known belongs to the departure before,
 * and would otherwise take the next departure's place (silencing it once dismissed). Dismissed, it goes; still shown, it
 * keeps showing but is settled with `now` as its time, so the next departure gets a notice of its own.
 */
export async function settleUnknownNoticeIn(tx: AppDbTx, missionId: string, now: number): Promise<void> {
  await tx.execute(`DELETE FROM ${Tables.sharingNotices} WHERE mission_id = ? AND departed_at = '' AND dismissed_at IS NOT NULL AND reason NOT LIKE 'callsign_%'`, [missionId]);
  await tx.execute(`UPDATE ${Tables.sharingNotices} SET departed_at = ? WHERE mission_id = ? AND departed_at = '' AND reason NOT LIKE 'callsign_%'`, [new Date(now).toISOString(), missionId]);
}

/** `addNoticeIn` in a write of its own. */
export const addNotice = (db: AppDb, n: NewNotice) => db.writeTransaction((tx) => addNoticeIn(tx, n));

/** The notices to show, newest first. */
export function observeNotices(db: AppDb): Observable<Notice[]> {
  return db
    .watch<Row>(
      `SELECT * FROM ${Tables.sharingNotices} WHERE dismissed_at IS NULL ORDER BY created_at DESC, id`,
      [],
      [Tables.sharingNotices],
    )
    .pipe(
      map((rows) =>
        rows.map((r) => {
          const reason = r.reason as NoticeReason;
          return { id: r.id, missionId: r.mission_id, missionName: r.mission_name, reason, departedAt: r.departed_at, text: noticeText({ missionName: r.mission_name, reason, callsign: r.callsign ?? '', otherCallsign: r.other_callsign ?? '' }) };
        }),
      ),
    );
}

/** Hides a notice for good. */
export const dismissNotice = (db: AppDb, id: string, now: number) =>
  db.execute(`UPDATE ${Tables.sharingNotices} SET dismissed_at = ? WHERE id = ?`, [now, id]);
