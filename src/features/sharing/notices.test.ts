/**
 * @jest-environment node
 */
import { firstValueFrom } from 'rxjs';

import type { AppDb } from '@/lib/db/app-db';
import { createSqlTestDb } from '@/lib/db/sql-test-db';

import { addNotice, dismissNotice, noticeText, observeNotices } from './notices';

const M = '01111111-1111-4111-8111-111111111111';
const T1 = '2026-11-20T10:00:00Z';

const shown = (db: AppDb) => firstValueFrom(observeNotices(db));
const all = (db: AppDb) => db.getAll<Record<string, unknown>>('SELECT mission_id, reason, departed_at, dismissed_at FROM sharing_notices ORDER BY created_at, id');
const notice = (reason: string, departedAt = T1, extra: { dismissed?: boolean; now?: number } = {}) => ({
  missionId: M,
  missionName: 'Op Northfield',
  reason: reason as never,
  departedAt,
  now: extra.now ?? 1,
  dismissed: extra.dismissed,
});

describe('noticeText', () => {
  it.each([
    ['removed', 'You were removed from Op Northfield. Your copy is kept on this device.'],
    ['mission_deleted', 'Op Northfield was deleted by its owner. Your copy is kept on this device.'],
    ['left', 'You left Op Northfield on another device and kept a copy.'],
    ['left_no_copy', 'You left Op Northfield on another device without keeping a copy.'],
    ['force_removed', 'Op Northfield was removed from this device by its owner.'],
    ['left_here', 'You left Op Northfield. Your copy is kept on this device.'],
    ['left_here_no_copy', 'You left Op Northfield.'],
    ['not_covered', "Op Northfield is no longer in the cloud because you're not subscribed. This device kept its own copy, as does any other device you're signed in on. See plans to sync again."],
    ['not_covered_member', 'Op Northfield is no longer shared by its host. Your copy is kept on this device.'],
    ['kept_on_device', 'Op Northfield is no longer synced. This device kept its own copy.'],
    ['', 'Op Northfield is no longer on this device.'],
  ])('%s', (reason, text) => {
    expect(noticeText({ missionName: 'Op Northfield', reason: reason as never })).toBe(text);
  });
});

describe('callsign notices', () => {
  const cs = (reason: string, callsign: string, extra: { dismissed?: boolean } = {}) => ({ ...notice(reason, '', extra), callsign, otherCallsign: 'HAWK' });

  it('read from the shown and the account callsign', () => {
    expect(noticeText({ missionName: 'Op Northfield', reason: 'callsign_numbered', callsign: 'HAWK 2', otherCallsign: 'HAWK' })).toBe(
      "HAWK is already taken in Op Northfield, so you're HAWK 2 there. Change it on its Team screen.",
    );
    expect(noticeText({ missionName: 'Op Northfield', reason: 'callsign_kept', callsign: 'RAVEN', otherCallsign: 'HAWK' })).toBe(
      "HAWK is already taken in Op Northfield, so you're still RAVEN there. Change it on its Team screen.",
    );
  });

  it('are one per mission, kind and callsign, kept once dismissed, and apart from departure notices', async () => {
    const db = createSqlTestDb();
    await addNotice(db, cs('callsign_numbered', 'HAWK 2'));
    await addNotice(db, cs('callsign_numbered', 'HAWK 2'));
    await addNotice(db, notice('removed', ''));
    expect(await shown(db)).toHaveLength(2);
    await dismissNotice(db, (await shown(db)).find((n) => n.reason === 'callsign_numbered')!.id, 5);
    await addNotice(db, cs('callsign_numbered', 'HAWK 2'));
    expect((await shown(db)).map((n) => n.reason)).toEqual(['removed']);
    await addNotice(db, cs('callsign_numbered', 'HAWK 3'));
    expect(await shown(db)).toHaveLength(2);
  });
});

describe('addNotice', () => {
  it('notices do not repeat: one per mission and departure time, kept once dismissed', async () => {
    const db = createSqlTestDb();
    await addNotice(db, notice('removed'));
    await addNotice(db, notice('removed'));
    const [n] = await shown(db);
    expect(n).toMatchObject({ missionId: M, missionName: 'Op Northfield', reason: 'removed', departedAt: T1 });
    expect(n.text).toBe('You were removed from Op Northfield. Your copy is kept on this device.');

    await dismissNotice(db, n.id, 5);
    await addNotice(db, notice('removed'));
    expect(await shown(db)).toEqual([]);
    expect(await all(db)).toHaveLength(1);
  });

  it('a notice whose departure time was unknown takes the time and reason once known, dismissed or not', async () => {
    const db = createSqlTestDb();
    await addNotice(db, notice('', ''));
    await addNotice(db, notice('', ''));
    expect((await shown(db)).map((n) => n.text)).toEqual(['Op Northfield is no longer on this device.']);

    await addNotice(db, notice('left'));
    expect((await shown(db)).map((n) => n.text)).toEqual(['You left Op Northfield on another device and kept a copy.']);
    expect(await all(db)).toEqual([{ mission_id: M, reason: 'left', departed_at: T1, dismissed_at: null }]);

    // Left on this phone: the notice is there, already dismissed, and stays so once the time is known.
    const other = createSqlTestDb();
    await addNotice(other, notice('left', '', { dismissed: true, now: 9 }));
    await addNotice(other, notice('left'));
    expect(await shown(other)).toEqual([]);
    expect(await all(other)).toEqual([{ mission_id: M, reason: 'left', departed_at: T1, dismissed_at: 9 }]);
  });

  it('a dismissed notice added with no time dismisses the unknown-time notice already there (the user left on this device)', async () => {
    const db = createSqlTestDb();
    await addNotice(db, notice('left_here', '', { now: 1 }));
    await addNotice(db, notice('left', '', { dismissed: true, now: 2 }));
    expect(await shown(db)).toEqual([]);
    expect(await all(db)).toEqual([{ mission_id: M, reason: 'left_here', departed_at: '', dismissed_at: 2 }]);
    // Already dismissed: kept as it was.
    await addNotice(db, notice('left', '', { dismissed: true, now: 3 }));
    expect((await all(db))[0].dismissed_at).toBe(2);
  });

  it('an unknown-time notice added after the known one merges into it', async () => {
    const db = createSqlTestDb();
    await addNotice(db, notice('left'));
    await addNotice(db, notice('', '', { now: 2 }));
    expect(await all(db)).toHaveLength(2);
    // The next check of departures finds the known one again.
    await addNotice(db, notice('left'));
    expect(await all(db)).toEqual([{ mission_id: M, reason: 'left', departed_at: T1, dismissed_at: null }]);
  });

  it('shows the newest first, until dismissed', async () => {
    const db = createSqlTestDb();
    await addNotice(db, notice('removed', T1, { now: 1 }));
    await addNotice(db, { ...notice('force_removed', T1, { now: 2 }), missionId: '02222222-2222-4222-8222-222222222222', missionName: 'Op Iron' });
    expect((await shown(db)).map((n) => n.missionName)).toEqual(['Op Iron', 'Op Northfield']);
  });
});
