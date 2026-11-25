import { firstValueFrom } from 'rxjs';
import { skip, take, toArray } from 'rxjs/operators';

import { setItemHidden, placePoint } from '@/features/map-items/commands';
import { createMission, markMissionOpened, recordMissionSnapshot } from '@/features/missions/commands';
import { observeMissionSummaries } from '@/features/missions/repository';
import { snapshotFile } from '@/features/missions/snapshot-files';
import { createOverlay, setItemInOverlay, setOverlayHidden } from '@/features/overlays/commands';
import { PRESET_SIDCS } from '@/features/symbology/presets';
import type { AppDb } from '@/lib/db/app-db';
import type { CommandContext } from '@/lib/db/command-context';
import { Tables } from '@/lib/db/schema';
import { makeTestContext } from '@/lib/db/test-database';

import { clearMissionData, emptyMissions, resetToFixtures } from './commands';
import { toFixture, type Fixture } from './fixtures';
import { readFixtureTables } from './repository';

const files = (jest.requireMock('expo-file-system') as { __files: Set<string> }).__files;

const ALL_TABLES = Object.values(Tables);
const VIEW_STATE = [Tables.itemViewState, Tables.missionViewState, Tables.overlayViewState];

async function count(db: AppDb, table: string): Promise<number> {
  return (await db.getOptional<{ n: number }>(`SELECT COUNT(*) AS n FROM ${table}`))!.n;
}

/** One mission with a point in an overlay, every kind of view state, and a thumbnail file. */
async function seed(ctx: CommandContext, name = 'Alpha'): Promise<string> {
  const m = await createMission(ctx, { name });
  if (!m.ok) throw new Error(m.message);
  const missionId = m.value.id;
  const p = await placePoint(ctx, { missionId, coord: { lat: 38.9, lon: -77 }, sidc: PRESET_SIDCS[0], name: 'P-1' });
  if (!p.ok) throw new Error(p.message);
  const o = await createOverlay(ctx, { missionId, name: 'Phase 1' });
  if (!o.ok) throw new Error(o.message);
  await setItemInOverlay(ctx, { missionId, itemId: p.value.id, overlayId: o.value.id, inOverlay: true });
  await setItemHidden(ctx, p.value.id, true);
  await setOverlayHidden(ctx, o.value.id, true);
  await markMissionOpened(ctx, missionId);
  const file = snapshotFile(missionId, 1);
  file.write('jpg');
  await recordMissionSnapshot(ctx, missionId, { uri: file.uri, takenAt: 1 });
  return missionId;
}

/** A fixture made the way Copy fixtures makes one: from a seeded database. */
async function seededFixture(): Promise<Fixture> {
  const source = makeTestContext();
  await seed(source, 'Alpha');
  await seed(source, 'Bravo');
  const fixture = toFixture(await readFixtureTables(source.db), source.now());
  files.clear();
  return fixture;
}

beforeEach(() => files.clear());

describe('readFixtureTables', () => {
  it('reads the four synced-shape tables sorted by id, and no view state', async () => {
    const ctx = makeTestContext();
    await seed(ctx, 'Bravo');
    await seed(ctx, 'Alpha');
    const t = await readFixtureTables(ctx.db);
    expect(Object.keys(t)).toEqual(['missions', 'mapItems', 'overlays', 'mapItemOverlays']);
    expect(t.missions).toHaveLength(2);
    expect(t.mapItems).toHaveLength(2);
    expect(t.overlays).toHaveLength(2);
    expect(t.mapItemOverlays).toHaveLength(2);
    const ids = t.missions.map((m) => m.id as string);
    expect(ids).toEqual([...ids].sort());
    expect(t.mapItems[0]).toMatchObject({ created_by: 'device-test', kind: 'point' });
  });

  it("on a synced file reads only the tables' own columns", async () => {
    const ctx = makeTestContext({ synced: true });
    await seed(ctx, 'Alpha');
    const t = await readFixtureTables(ctx.db);
    expect(Object.keys(t.missions[0]).sort()).toEqual(['created_at', 'created_by', 'id', 'name', 'updated_at']);
  });
});

describe('resetToFixtures', () => {
  it('replaces every mission row and clears view state and thumbnails, timestamps recomputed from now', async () => {
    const fixture = await seededFixture();
    const ctx = makeTestContext();
    await seed(ctx, 'Old');
    expect(files.size).toBe(1);

    const r = await resetToFixtures(ctx, fixture);
    expect(r).toEqual({ ok: true, value: { missions: 2, mapItems: 2 } });

    for (const table of VIEW_STATE) expect(await count(ctx.db, table)).toBe(0);
    expect(files.size).toBe(0);
    const t = await readFixtureTables(ctx.db);
    expect(t.missions.map((m) => m.name).sort()).toEqual(['Alpha', 'Bravo']);
    expect(t.mapItems.every((i) => i.created_by === 'fixture' && i.updated_by === 'fixture')).toBe(true);
    // Read back now, the rows are the fixture again: same ids, same offsets from the reset's own now.
    const resetAt = (t.missions[0].created_at as number) + (fixture.missions[0].created_at_ago as number);
    expect(toFixture(t, resetAt)).toEqual(fixture);
    expect(resetAt).toBeGreaterThan(1_700_000_000_000);
  });

  it('is idempotent: a second reset gives the same rows', async () => {
    const fixture = await seededFixture();
    const ctx = makeTestContext();
    await resetToFixtures(ctx, fixture);
    const once = await readFixtureTables(ctx.db);
    await resetToFixtures(ctx, fixture);
    const twice = await readFixtureTables(ctx.db);
    // Same rows; only the timestamps moved with the clock.
    const at = (t: typeof once) => (t.missions[0].created_at as number) + (fixture.missions[0].created_at_ago as number);
    expect(toFixture(twice, at(twice))).toEqual(toFixture(once, at(once)));
    expect(twice.mapItems.map((i) => i.id)).toEqual(once.mapItems.map((i) => i.id));
  });

  it('the missions list (which watches the tables) refreshes', async () => {
    const fixture = await seededFixture();
    const ctx = makeTestContext();
    await seed(ctx, 'Old');
    const emissions = firstValueFrom(observeMissionSummaries(ctx.db).pipe(skip(1), take(1), toArray()));
    await new Promise((resolve) => setTimeout(resolve, 50));
    await resetToFixtures(ctx, fixture);
    const [list] = await emissions;
    expect(list.map((m) => m.name).sort()).toEqual(['Alpha', 'Bravo']);
  });
});

describe('emptyMissions', () => {
  it('clears the mission tables and view state, inserting nothing', async () => {
    const ctx = makeTestContext();
    await seed(ctx);
    expect(await emptyMissions(ctx)).toEqual({ ok: true, value: { missions: 0, mapItems: 0 } });
    for (const table of ALL_TABLES) expect(await count(ctx.db, table)).toBe(0);
    expect(files.size).toBe(0);
  });
});

describe('clearMissionData', () => {
  it('empties every table of a database', async () => {
    const ctx = makeTestContext();
    await seed(ctx);
    await clearMissionData(ctx.db);
    for (const table of ALL_TABLES) expect(await count(ctx.db, table)).toBe(0);
  });
});
