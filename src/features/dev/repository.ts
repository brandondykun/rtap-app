import type { AppDbTx } from '@/lib/db/app-db';
import { sharedColumns } from '@/lib/db/schema';

import { FIXTURE_TABLES, type FixtureRow, type FixtureTables } from './fixtures';

/** Development only: every row of the four tables a fixture holds, each table sorted by id (Copy fixtures). */
export async function readFixtureTables(db: AppDbTx): Promise<FixtureTables> {
  // The columns by name: a synced file's tables also read the write-only `_deleted` and `_metadata`.
  const read = (table: (typeof FIXTURE_TABLES)[keyof typeof FIXTURE_TABLES]) =>
    db.getAll<FixtureRow>(`SELECT ${sharedColumns(table).join(', ')} FROM ${table} ORDER BY id`);
  const [missions, mapItems, overlays, mapItemOverlays] = await Promise.all([
    read(FIXTURE_TABLES.missions),
    read(FIXTURE_TABLES.mapItems),
    read(FIXTURE_TABLES.overlays),
    read(FIXTURE_TABLES.mapItemOverlays),
  ]);
  return { missions, mapItems, overlays, mapItemOverlays };
}
