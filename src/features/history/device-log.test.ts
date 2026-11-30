/**
 * @jest-environment node
 */
import { createTestDatabase, makeTestContext } from '@/lib/db/test-database';

import { DEVICE_LOG_CAP, HISTORY_DAYS, pruneDeviceLog, recordChange } from './device-log';

const DAY = 86_400_000;

describe('recordChange', () => {
  it("writes one entry on a file that doesn't sync", async () => {
    const ctx = makeTestContext();
    await ctx.db.writeTransaction((tx) =>
      recordChange(tx, ctx, {
        missionId: 'm1',
        subject: 'map_item',
        subjectId: 'i1',
        action: 'updated',
        fields: ['name'],
        values: { name: 'Bravo' },
        subjectName: 'Bravo',
        itemKind: 'point',
        sidc: 'S',
        at: 5,
      }),
    );
    const rows = await ctx.db.getAll<Record<string, unknown>>('SELECT * FROM activity_log');
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({
      mission_id: 'm1',
      subject: 'map_item',
      subject_id: 'i1',
      action: 'updated',
      changed_fields: '["name"]',
      new_values: '{"name":"Bravo"}',
      subject_name: 'Bravo',
      item_kind: 'point',
      sidc: 'S',
      occurred_at: 5,
    });
  });

  it('does nothing for a shared mission: the server keeps its log', async () => {
    const ctx = makeTestContext({ synced: true });
    await ctx.db.writeTransaction((tx) =>
      recordChange(tx, ctx, { missionId: 'm1', subject: 'mission', subjectId: 'm1', action: 'created', at: 5 }),
    );
    expect(await ctx.db.getAll('SELECT * FROM activity_log')).toEqual([]);
  });

  it('logs a personal mission of a synced file, which never reaches the server', async () => {
    const ctx = makeTestContext({ synced: true, allShared: false });
    await ctx.db.execute('INSERT INTO missions (id, name) VALUES (?, ?)', ['m1', 'Mine']);
    await ctx.db.writeTransaction((tx) =>
      recordChange(tx, ctx, { missionId: 'm1', subject: 'mission', subjectId: 'm1', action: 'created', at: 5 }),
    );
    expect(await ctx.db.getAll('SELECT mission_id FROM activity_log')).toEqual([{ mission_id: 'm1' }]);
  });
});

describe('pruneDeviceLog', () => {
  it('drops entries older than 30 days and keeps the newest 5000 per mission', async () => {
    expect(HISTORY_DAYS).toBe(30);
    expect(DEVICE_LOG_CAP).toBe(5000);
    const db = createTestDatabase();
    const now = 100 * DAY;
    const insert = (id: string, mission: string, at: number) =>
      db.execute(
        "INSERT INTO activity_log (id, mission_id, subject, subject_id, action, changed_fields, new_values, occurred_at) VALUES (?, ?, 'mission', 'x', 'updated', '[]', '{}', ?)",
        [id, mission, at],
      );
    await insert('old', 'm1', now - 31 * DAY);
    await insert('edge', 'm2', now - 29 * DAY);
    await db.execute(
      `WITH RECURSIVE n(i) AS (SELECT 0 UNION ALL SELECT i + 1 FROM n WHERE i < ?)
       INSERT INTO activity_log (id, mission_id, subject, subject_id, action, changed_fields, new_values, occurred_at)
       SELECT 'n' || i, 'm1', 'mission', 'x', 'updated', '[]', '{}', ? + i FROM n`,
      [DEVICE_LOG_CAP + 2, now - 1000],
    );

    await pruneDeviceLog(db, now);

    const m1 = await db.getAll<{ id: string }>("SELECT id FROM activity_log WHERE mission_id = 'm1' ORDER BY occurred_at");
    expect(m1).toHaveLength(DEVICE_LOG_CAP);
    expect(m1[0].id).toBe('n3');
    expect(m1.some((r) => r.id === 'old')).toBe(false);
    expect(await db.getAll("SELECT id FROM activity_log WHERE mission_id = 'm2'")).toHaveLength(1);
  });
});
