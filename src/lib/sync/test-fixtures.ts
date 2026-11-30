import { readFileSync } from 'node:fs';
import { join } from 'node:path';

import type { AppDb } from '@/lib/db/app-db';
import { insertRows, type SqlValue } from '@/lib/db/insert-rows';
import { makeSchema, Tables } from '@/lib/db/schema';
import { createSharedViews } from '@/lib/db/shared-views';
import { sqlTestPowerSync } from '@/lib/db/sql-test-db';

import { shareMission } from './first-copy';

type Row = Record<string, SqlValue>;

// The development fixtures (5 missions), read as data: src/lib can't import from features.
const FIXTURE_FILE = join(__dirname, '../../features/dev/fixtures/missions.json');

const FIXTURE_KEYS = {
  missions: Tables.missions,
  overlays: Tables.overlays,
  mapItems: Tables.mapItems,
  mapItemOverlays: Tables.mapItemOverlays,
} as const;

/** The fixture rows per table, `x_at_ago` stored as `x_at` (the offset itself: any fixed timestamp will do). */
export function fixtureRows(): Record<string, Row[]> {
  const fixture = JSON.parse(readFileSync(FIXTURE_FILE, 'utf8')) as Record<string, Row[]>;
  return Object.fromEntries(
    Object.entries(FIXTURE_KEYS).map(([key, table]) => [
      table,
      fixture[key].map((row) => Object.fromEntries(Object.entries(row).map(([k, v]) => [k.replace(/_at_ago$/, '_at'), v]))),
    ]),
  );
}

/** Inserts the fixtures into the visible tables (the local-only ones on a file that doesn't sync yet). */
export async function seedFixtures(db: AppDb): Promise<Record<string, Row[]>> {
  const rows = fixtureRows();
  for (const [table, tableRows] of Object.entries(rows)) for (const row of tableRows) await insertRows(db, table, [row]);
  return rows;
}

/** Switches a test database to the synced schema, as the app does when a file starts syncing. Test use only. */
export async function switchToSynced(db: AppDb): Promise<void> {
  const powerSync = sqlTestPowerSync(db);
  // updateSchema doesn't wait for the database to finish opening, as queries do.
  await powerSync.waitForReady();
  await powerSync.updateSchema(makeSchema(true));
  await createSharedViews((sql) => powerSync.execute(sql));
}

/** Completes every queued upload, as a successful upload does. Test use only. */
export async function emptyUploadQueue(db: AppDb): Promise<void> {
  const powerSync = sqlTestPowerSync(db);
  for (let tx = await powerSync.getNextCrudTransaction(); tx; tx = await powerSync.getNextCrudTransaction()) await tx.complete();
}

/**
 * Shares every personal mission of a synced test database, most recently opened first, as pressing Start on each would.
 * Returns how many it shared. Test use only.
 */
export async function shareAllMissions(db: AppDb): Promise<number> {
  const ids = await db.getAll<{ id: string }>(
    `SELECT m.id FROM local_${Tables.missions} m
     LEFT JOIN (SELECT mission_id, MAX(last_opened_at) AS opened FROM ${Tables.missionViewState} GROUP BY mission_id) v ON v.mission_id = m.id
     WHERE m.id NOT IN (SELECT mission_id FROM ${Tables.syncCopiedMissions}) ORDER BY v.opened IS NULL, v.opened DESC, m.id`,
  );
  let shared = 0;
  for (const { id } of ids) if (await shareMission(db, id)) shared++;
  return shared;
}
