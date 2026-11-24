/**
 * @jest-environment node
 */
import { createSqlTestDb } from '@/lib/db/sql-test-db';
import { copyMissions, restoreOriginals } from '@/lib/sync/first-copy';
import { RESTORE_REFUSED } from '@/lib/sync/problems';
import { seedFixtures, switchToSynced } from '@/lib/sync/test-fixtures';

import { problemNames } from './problem-toast';

describe('problemNames', () => {
  it('names a restored row gone since by the original it was restored from', async () => {
    const db = createSqlTestDb();
    await seedFixtures(db);
    await switchToSynced(db);
    await copyMissions(db);
    const original = (await db.getOptional<{ id: string; mission_id: string; name: string }>(
      "SELECT id, mission_id, name FROM inactive_local_map_items WHERE kind = 'point' AND name != '' ORDER BY id LIMIT 1",
    ))!;
    const mission = (await db.getOptional<{ name: string }>('SELECT name FROM inactive_local_missions WHERE id = ?', [original.mission_id]))!;
    await restoreOriginals(db, [original.id]);
    const copy = (await db.getOptional<{ id: string }>('SELECT id FROM sync_restored_rows WHERE restored_from = ?', [original.id]))!.id;
    // Refused again and taken off the phone, as the next download does.
    await db.execute('DELETE FROM ps_data__synced_map_items WHERE id = ?', [copy]);

    const problem = { rowId: copy, table: 'map_items', missionId: original.mission_id, code: RESTORE_REFUSED, field: null, detail: null, createdAt: 1 };
    expect(await problemNames(db, problem, null)).toEqual({ mission: mission.name, item: original.name, noun: expect.any(String) });
  });
});
