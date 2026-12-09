import { newId } from './new-id';
import { appSchema, makeSchema, sharedColumns, Tables } from './schema';
import { deviceTable, LOCAL_ONLY_TABLES, READ_ONLY_SYNCED_TABLES, SYNCED_TABLE_NAMES, SYNCED_TABLES } from './sync-config';
import { createTestDatabase } from './test-database';

const UUID_V4 = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;

// Every column of the WatermelonDB schema (v4) this replaced, with the SQLite type it now has:
// strings TEXT, timestamps and booleans (0/1) INTEGER, meters/feet REAL.
const OLD_COLUMNS: Record<string, Record<string, 'TEXT' | 'INTEGER' | 'REAL'>> = {
  [Tables.missions]: { name: 'TEXT', created_by: 'TEXT', created_at: 'INTEGER', updated_at: 'INTEGER' },
  [Tables.mapItems]: {
    mission_id: 'TEXT',
    kind: 'TEXT',
    geometry: 'TEXT',
    sidc: 'TEXT',
    name: 'TEXT',
    notes: 'TEXT',
    style: 'TEXT',
    elevation_m: 'REAL',
    threat_range_m: 'REAL',
    horizontal_range_m: 'REAL',
    vertical_range_ft: 'REAL',
    created_by: 'TEXT',
    updated_by: 'TEXT',
    created_at: 'INTEGER',
    updated_at: 'INTEGER',
  },
  [Tables.itemViewState]: { map_item_id: 'TEXT', hidden: 'INTEGER', show_ring: 'INTEGER', updated_at: 'INTEGER' },
  [Tables.missionViewState]: { mission_id: 'TEXT', last_opened_at: 'INTEGER', camera: 'TEXT', snapshot: 'TEXT', updated_at: 'INTEGER' },
};

describe('database', () => {
  it('stores records under UUIDv4 ids with ms timestamps', async () => {
    const db = createTestDatabase();
    const id = newId();
    expect(id).toMatch(UUID_V4);
    await db.execute('INSERT INTO missions (id, name, created_by, created_at, updated_at) VALUES (?, ?, ?, ?, ?)', [
      id,
      'Alpha',
      'device-1',
      1_700_000_000_000,
      1_700_000_000_000,
    ]);
    expect(await db.getOptional('SELECT * FROM missions WHERE id = ?', [id])).toEqual({
      id,
      name: 'Alpha',
      created_by: 'device-1',
      created_at: 1_700_000_000_000,
      updated_at: 1_700_000_000_000,
      // Server-owned: only a synced file's missions have them.
      members_can_invite: null,
      owner_public_id: null,
      join_code: null,
      started_at: null,
      ended_at: null,
      runs_until: null,
      plan_seats: null,
      pass_seats: null,
      pass_until: null,
      sync_only: null,
      uncovered_since: null,
      location_stopped_at: null,
    });
  });

  it('classifies every table: each shared table has a local-only and a synced table, the rest are local-only', () => {
    for (const synced of [false, true]) {
      const tables = makeSchema(synced).tables.map((t) => t.name).sort();
      expect([...SYNCED_TABLES, ...Object.values(SYNCED_TABLE_NAMES), ...READ_ONLY_SYNCED_TABLES, ...LOCAL_ONLY_TABLES].sort()).toEqual(tables);
    }
  });

  it('names the synced tables as the server sends them', () => {
    expect(SYNCED_TABLE_NAMES).toEqual({
      missions: 'synced_missions',
      map_items: 'synced_map_items',
      overlays: 'synced_overlays',
      map_item_overlays: 'synced_map_item_overlays',
    });
    expect(deviceTable('synced_map_items')).toBe('map_items');
    expect(deviceTable('map_items')).toBeNull();
    expect(deviceTable('item_view_state')).toBeNull();
    expect(deviceTable('toString')).toBeNull();
  });

  it('switches only view names: every table keeps its name, columns and indexes in both schemas', () => {
    // A local-only table removed, renamed or made synced loses its rows, so the two schemas differ in view names only.
    const strip = (synced: boolean) => makeSchema(synced).tables.map((t) => ({ ...t.toJSON(), view_name: undefined }));
    expect(strip(true)).toEqual(strip(false));
    for (const synced of [false, true]) {
      const byName = Object.fromEntries(makeSchema(synced).tables.map((t) => [t.name, t]));
      for (const name of SYNCED_TABLES) {
        expect(byName[name].localOnly).toBe(true);
        expect(byName[SYNCED_TABLE_NAMES[name]].localOnly).toBe(false);
        expect(byName[SYNCED_TABLE_NAMES[name]].toJSON().columns).toEqual(byName[name].toJSON().columns);
        expect(byName[SYNCED_TABLE_NAMES[name]].indexes.map((i) => i.toJSON(byName[name]))).toEqual(
          byName[name].indexes.map((i) => i.toJSON(byName[name])),
        );
      }
      for (const name of LOCAL_ONLY_TABLES) expect(byName[name].localOnly).toBe(true);
    }
  });

  it('the plain names reach the local tables until a file syncs, then views over both', () => {
    const views = (synced: boolean) => Object.fromEntries(makeSchema(synced).tables.map((t) => [t.name, t.viewName]));
    expect(views(false)).toMatchObject({ missions: 'missions', synced_missions: 'inactive_synced_missions' });
    expect(views(true)).toMatchObject({ missions: 'local_missions', synced_missions: 'synced_missions' });
    for (const name of LOCAL_ONLY_TABLES) {
      expect(views(false)[name]).toBe(name);
      expect(views(true)[name]).toBe(name);
    }
  });

  it('keeps every column of the old schema, with its type', () => {
    // Every old table is still there (newer ones, like overlays, come after it).
    expect(appSchema.tables.map((t) => t.name)).toEqual(expect.arrayContaining(Object.keys(OLD_COLUMNS)));
    for (const table of appSchema.tables.filter((t) => t.name in OLD_COLUMNS)) {
      const types = Object.fromEntries(table.columns.map((c) => [c.name, c.type]));
      expect(types).toEqual(expect.objectContaining(OLD_COLUMNS[table.name]));
    }
  });

  it("copies never carry a mission's server-owned columns", () => {
    expect(sharedColumns('missions')).toEqual(['id', 'name', 'created_by', 'created_at', 'updated_at']);
  });

  it('keeps view state local', () => {
    expect(LOCAL_ONLY_TABLES).toEqual(
      expect.arrayContaining([Tables.itemViewState, Tables.missionViewState, Tables.overlayViewState, Tables.syncProblems]),
    );
  });
});
