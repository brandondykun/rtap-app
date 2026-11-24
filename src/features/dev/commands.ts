import { pointGeometry } from '@/features/map-items/geometry';
import { createMission, saveMissionCamera } from '@/features/missions/commands';
import { deleteMissionSnapshots } from '@/features/missions/snapshot-files';
import { PRESET_SIDCS } from '@/features/symbology/presets';
import type { AppDb, AppDbTx } from '@/lib/db/app-db';
import type { CommandContext } from '@/lib/db/command-context';
import { insertRows, type SqlValue } from '@/lib/db/insert-rows';
import { newId } from '@/lib/db/new-id';
import { Tables } from '@/lib/db/schema';
import { destination } from '@/lib/geo/measure/geodesic';
import type { LatLon } from '@/lib/geo/types';
import { err, ok, type Result } from '@/lib/result';

import { EMPTY_FIXTURE, FIXTURE_TABLES, fromFixture, type Fixture } from './fixtures';

/** Development only: data for the map-performance check (spec §8.8 rule 6). */
export const PERF_SEED_CENTER: LatLon = { lat: 38.8977, lon: -77.0365 };
export const PERF_SEED_COUNT = 5000;
const MAX_COUNT = 20000;

type SeedOptions = { count: number; center?: LatLon; radiusM?: number; random?: () => number; name?: string };

export async function seedPerformanceMission(
  ctx: CommandContext,
  { count, center = PERF_SEED_CENTER, radiusM = 5000, random = Math.random, name = `Perf ${count}` }: SeedOptions,
): Promise<Result<{ missionId: string }, 'invalid_count' | 'write_failed'>> {
  if (!Number.isInteger(count) || count < 1 || count > MAX_COUNT) {
    return err('invalid_count', `Count must be a whole number from 1 to ${MAX_COUNT}`);
  }
  const mission = await createMission(ctx, { name });
  if (!mission.ok) return err('write_failed', mission.message);
  const missionId = mission.value.id;
  const actor = ctx.actorId();
  const now = ctx.now();
  const rows: Record<string, SqlValue>[] = [];
  for (let i = 0; i < count; i++) {
    // sqrt keeps points evenly spread over the disc instead of bunched at the center.
    const coord = destination(center, random() * 360, radiusM * Math.sqrt(random()));
    rows.push({
      id: newId(),
      mission_id: missionId,
      kind: 'point',
      geometry: pointGeometry(coord),
      sidc: PRESET_SIDCS[i % PRESET_SIDCS.length],
      name: `P-${i + 1}`,
      notes: null,
      style: null,
      elevation_m: null,
      threat_range_m: null,
      horizontal_range_m: null,
      vertical_range_ft: null,
      created_by: actor,
      updated_by: actor,
      created_at: now,
      updated_at: now,
    });
  }

  try {
    // One transaction; insertRows writes multi-row INSERTs of 500.
    await ctx.db.writeTransaction((tx) => insertRows(tx, Tables.mapItems, rows));
  } catch (e) {
    return err('write_failed', String(e));
  }

  await saveMissionCamera(ctx, missionId, { center, zoom: 12, bearing: 0 });
  return ok({ missionId });
}

/** Every table of the app's database: the four a fixture holds and this device's view state of them. */
const ALL_TABLES = Object.values(Tables);

async function deleteAll(tx: AppDbTx): Promise<void> {
  for (const table of ALL_TABLES) await tx.execute(`DELETE FROM ${table}`);
}

/**
 * Development only: empties every table of a database (Fresh install, for each account's file that doesn't sync). Never
 * on a file that syncs: its deletes would be uploaded, deleting the missions on the server and every phone.
 */
export function clearMissionData(db: AppDb): Promise<void> {
  return db.writeTransaction(deleteAll);
}

/**
 * Development only (Reset to fixtures): in one write, deletes every mission, item, overlay and view state of the open
 * database, then inserts the fixture's rows with timestamps now − offset. The deleted missions' thumbnails go too.
 */
export async function resetToFixtures(ctx: CommandContext, fixture: Fixture): Promise<Result<{ missions: number; mapItems: number }, 'write_failed'>> {
  const rows = fromFixture(fixture, ctx.now());
  let oldMissionIds: string[];
  try {
    oldMissionIds = await ctx.db.writeTransaction(async (tx) => {
      const old = await tx.getAll<{ id: string }>(`SELECT id FROM ${Tables.missions}`);
      await deleteAll(tx);
      for (const key of ['missions', 'overlays', 'mapItems', 'mapItemOverlays'] as const) await insertRows(tx, FIXTURE_TABLES[key], rows[key]);
      return old.map((m) => m.id);
    });
  } catch (e) {
    return err('write_failed', String(e));
  }
  for (const id of oldMissionIds) deleteMissionSnapshots(id);
  return ok({ missions: rows.missions.length, mapItems: rows.mapItems.length });
}

/** Development only (Empty): Reset to fixtures with no fixtures; the account is left with no missions. */
export function emptyMissions(ctx: CommandContext): Promise<Result<{ missions: number; mapItems: number }, 'write_failed'>> {
  return resetToFixtures(ctx, EMPTY_FIXTURE);
}
