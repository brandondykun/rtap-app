/**
 * @jest-environment node
 */
import type { components } from '@/lib/api/schema';
import { createSqlTestDb } from '@/lib/db/sql-test-db';

import { checkRows } from './limits';
import { seedFixtures } from './test-fixtures';

type SyncLimits = components['schemas']['SyncLimits'];

// What the server sends (api: field_limits()).
const LIMITS: SyncLimits = {
  max_upload_bytes: 10_485_760,
  max_upload_operations: 10_000,
  fields: {
    missions: { name: 256 },
    map_items: { kind: 32, geometry: 1_000_000, sidc: 32, name: 256, notes: 20_000, style: 20_000 },
    overlays: { name: 256 },
  },
};

const POINT = '{"type":"Point","coordinates":[-77,38.9]}';

async function seedMission(db: ReturnType<typeof createSqlTestDb>, item: { name?: string; geometry?: string | null; style?: string | null }) {
  await db.execute('INSERT INTO missions (id, name, created_at, updated_at) VALUES (?, ?, ?, ?)', ['m1', 'Alpha', 1, 1]);
  await db.execute('INSERT INTO map_items (id, mission_id, kind, geometry, name, style, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, 1, 1)', [
    'i1',
    'm1',
    'point',
    item.geometry === undefined ? POINT : item.geometry,
    item.name ?? 'P-1',
    item.style ?? null,
  ]);
}

describe('checkRows', () => {
  it('finds nothing wrong with the development fixtures', async () => {
    const db = createSqlTestDb();
    await seedFixtures(db);
    expect(await checkRows(db, LIMITS)).toEqual([]);
  });

  it('finds an item name longer than the server allows', async () => {
    const db = createSqlTestDb();
    await seedMission(db, { name: 'x'.repeat(257) });
    expect(await checkRows(db, LIMITS)).toEqual([{ table: 'map_items', rowId: 'i1', missionId: 'm1', field: 'name', code: 'too_long' }]);
  });

  it('allows a name of exactly the limit, counted in characters', async () => {
    const db = createSqlTestDb();
    // 256 characters, 512 UTF-16 code units.
    await seedMission(db, { name: '😀'.repeat(256) });
    expect(await checkRows(db, LIMITS)).toEqual([]);
  });

  it('finds a too-long mission and overlay name', async () => {
    const db = createSqlTestDb();
    await db.execute('INSERT INTO missions (id, name, created_at, updated_at) VALUES (?, ?, 1, 1)', ['m1', 'x'.repeat(257)]);
    await db.execute('INSERT INTO overlays (id, mission_id, name, sort_order, created_at, updated_at) VALUES (?, ?, ?, 0, 1, 1)', ['o1', 'm1', 'y'.repeat(300)]);
    expect(await checkRows(db, LIMITS)).toEqual([
      { table: 'missions', rowId: 'm1', missionId: 'm1', field: 'name', code: 'too_long' },
      { table: 'overlays', rowId: 'o1', missionId: 'm1', field: 'name', code: 'too_long' },
    ]);
  });

  it('finds geometry that is not JSON', async () => {
    const db = createSqlTestDb();
    await seedMission(db, { geometry: '{"type":"Point",' });
    expect(await checkRows(db, LIMITS)).toEqual([{ table: 'map_items', rowId: 'i1', missionId: 'm1', field: 'geometry', code: 'invalid_json' }]);
  });

  it('finds missing geometry and a style that is not JSON; no style is fine', async () => {
    const db = createSqlTestDb();
    await seedMission(db, { geometry: null, style: 'not json' });
    expect(await checkRows(db, LIMITS)).toEqual([
      { table: 'map_items', rowId: 'i1', missionId: 'm1', field: 'geometry', code: 'invalid_json' },
      { table: 'map_items', rowId: 'i1', missionId: 'm1', field: 'style', code: 'invalid_json' },
    ]);
  });

  it('finds a row bigger than one upload can carry, on its largest field', async () => {
    const db = createSqlTestDb();
    const notes = 'n'.repeat(900);
    await seedMission(db, { name: 'P-1' });
    await db.execute('UPDATE map_items SET notes = ? WHERE id = ?', [notes, 'i1']);
    const limits = { ...LIMITS, max_upload_bytes: 500 };
    expect(await checkRows(db, limits)).toEqual([{ table: 'map_items', rowId: 'i1', missionId: 'm1', field: 'notes', code: 'too_long' }]);
  });

  // What the upload serializers require (api: missions/upload_serializers.py), so a copied row is never refused for it.
  it('finds a missing mission or overlay name, item kind and overlay order', async () => {
    const db = createSqlTestDb();
    await db.execute('INSERT INTO missions (id, name, created_at, updated_at) VALUES (?, NULL, 1, 1)', ['m1']);
    await db.execute('INSERT INTO overlays (id, mission_id, name, sort_order, created_at, updated_at) VALUES (?, ?, NULL, NULL, 1, 1)', ['o1', 'm1']);
    await db.execute('INSERT INTO map_items (id, mission_id, kind, geometry, created_at, updated_at) VALUES (?, ?, NULL, ?, 1, 1)', ['i1', 'm1', POINT]);
    expect(await checkRows(db, LIMITS)).toEqual([
      { table: 'missions', rowId: 'm1', missionId: 'm1', field: 'name', code: 'missing' },
      { table: 'map_items', rowId: 'i1', missionId: 'm1', field: 'kind', code: 'missing' },
      { table: 'overlays', rowId: 'o1', missionId: 'm1', field: 'name', code: 'missing' },
      { table: 'overlays', rowId: 'o1', missionId: 'm1', field: 'sort_order', code: 'missing' },
    ]);
  });

  it('finds a created or edited time that is missing or negative, on every table', async () => {
    const db = createSqlTestDb();
    await db.execute('INSERT INTO missions (id, name, created_at, updated_at) VALUES (?, ?, NULL, -1)', ['m1', 'Alpha']);
    await db.execute('INSERT INTO map_items (id, mission_id, kind, geometry, created_at, updated_at) VALUES (?, ?, ?, ?, -5, 1)', ['i1', 'm1', 'point', POINT]);
    await db.execute('INSERT INTO overlays (id, mission_id, name, sort_order, created_at, updated_at) VALUES (?, ?, ?, 0, 1, NULL)', ['o1', 'm1', 'Fires']);
    await db.execute('INSERT INTO map_item_overlays (id, mission_id, map_item_id, overlay_id, created_at) VALUES (?, ?, ?, ?, NULL)', ['l1', 'm1', 'i1', 'o1']);
    expect(await checkRows(db, LIMITS)).toEqual([
      { table: 'missions', rowId: 'm1', missionId: 'm1', field: 'created_at', code: 'invalid_time' },
      { table: 'missions', rowId: 'm1', missionId: 'm1', field: 'updated_at', code: 'invalid_time' },
      { table: 'map_items', rowId: 'i1', missionId: 'm1', field: 'created_at', code: 'invalid_time' },
      { table: 'overlays', rowId: 'o1', missionId: 'm1', field: 'updated_at', code: 'invalid_time' },
      { table: 'map_item_overlays', rowId: 'l1', missionId: 'm1', field: 'created_at', code: 'invalid_time' },
    ]);
  });

  // The views read integer columns as integers, so a fraction can't reach the check.
  it('finds an overlay order outside 32 bits', async () => {
    const db = createSqlTestDb();
    await db.execute('INSERT INTO missions (id, name, created_at, updated_at) VALUES (?, ?, 1, 1)', ['m1', 'Alpha']);
    const overlay = (id: string, order: number) =>
      db.execute('INSERT INTO overlays (id, mission_id, name, sort_order, created_at, updated_at) VALUES (?, ?, ?, ?, 1, 1)', [id, 'm1', id, order]);
    await overlay('o1', 2 ** 31);
    await overlay('o2', -(2 ** 31) - 1);
    await overlay('o4', 2 ** 31 - 1);
    await overlay('o5', -(2 ** 31));
    expect(await checkRows(db, LIMITS)).toEqual(
      ['o1', 'o2'].map((rowId) => ({ table: 'overlays', rowId, missionId: 'm1', field: 'sort_order', code: 'out_of_range' })),
    );
  });
});
