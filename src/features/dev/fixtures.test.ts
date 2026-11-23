import { EMPTY_FIXTURE, FIXTURE_ACTOR, fixtureSummary, formatFixture, fromFixture, parseFixture, toFixture, type FixtureTables } from './fixtures';

const NOW = 1_800_000_000_000;

const rows: FixtureTables = {
  missions: [
    { name: 'Bravo', id: 'm2', created_by: 'user-1', created_at: NOW - 5000, updated_at: NOW - 1000 },
    { name: 'Alpha', id: 'm1', created_by: 'user-1', created_at: NOW - 9000, updated_at: NOW - 2000 },
  ],
  mapItems: [
    {
      id: 'i1',
      mission_id: 'm1',
      kind: 'point',
      geometry: '{"type":"Point","coordinates":[1,2]}',
      sidc: 'SFGPU',
      name: 'P-1',
      notes: null,
      style: null,
      elevation_m: 12.5,
      threat_range_m: null,
      horizontal_range_m: null,
      vertical_range_ft: null,
      created_by: 'user-1',
      updated_by: 'user-2',
      created_at: NOW - 3000,
      updated_at: NOW - 100,
    },
  ],
  overlays: [{ id: 'o1', mission_id: 'm1', name: 'Phase 1', sort_order: 0, created_by: 'user-1', created_at: NOW - 400, updated_at: NOW - 300 }],
  mapItemOverlays: [{ id: 'l1', mission_id: 'm1', map_item_id: 'i1', overlay_id: 'o1', created_at: NOW - 200 }],
};

describe('toFixture', () => {
  it('stores offsets before now, never timestamps, and stamps every author as fixture', () => {
    const f = toFixture(rows, NOW);
    expect(f.version).toBe(1);
    expect(f.missions[0]).toEqual({ id: 'm1', created_at_ago: 9000, created_by: FIXTURE_ACTOR, name: 'Alpha', updated_at_ago: 2000 });
    expect(f.mapItems[0]).toMatchObject({ created_by: 'fixture', updated_by: 'fixture', created_at_ago: 3000, updated_at_ago: 100, elevation_m: 12.5, notes: null });
    expect(f.mapItemOverlays[0]).toEqual({ id: 'l1', created_at_ago: 200, map_item_id: 'i1', mission_id: 'm1', overlay_id: 'o1' });
    const json = formatFixture(f);
    expect(json).not.toMatch(/"created_at"|"updated_at"|user-1|user-2/);
    expect(json).not.toMatch(/view_state|camera|snapshot|last_opened/);
  });

  it('holds only the four tables, rows sorted by id, keys in a stable order (id first)', () => {
    const f = toFixture(rows, NOW);
    expect(Object.keys(f)).toEqual(['version', 'missions', 'mapItems', 'overlays', 'mapItemOverlays']);
    expect(f.missions.map((m) => m.id)).toEqual(['m1', 'm2']);
    expect(Object.keys(f.missions[1])).toEqual(['id', 'created_at_ago', 'created_by', 'name', 'updated_at_ago']);
    // The same rows in another order give the same text.
    const shuffled = { ...rows, missions: [...rows.missions].reverse().map((m) => Object.fromEntries(Object.entries(m).reverse())) };
    expect(formatFixture(toFixture(shuffled, NOW))).toBe(formatFixture(f));
  });

  it('pretty-prints', () => {
    expect(formatFixture(EMPTY_FIXTURE)).toBe('{\n  "version": 1,\n  "missions": [],\n  "mapItems": [],\n  "overlays": [],\n  "mapItemOverlays": []\n}\n');
  });
});

describe('fromFixture', () => {
  it('turns offsets back into timestamps before the given now', () => {
    const later = NOW + 60_000;
    const back = fromFixture(toFixture(rows, NOW), later);
    expect(back.missions.find((m) => m.id === 'm1')).toEqual({ id: 'm1', created_at: later - 9000, created_by: 'fixture', name: 'Alpha', updated_at: later - 2000 });
    expect(back.mapItems[0]).toMatchObject({ created_at: later - 3000, updated_at: later - 100, updated_by: 'fixture' });
    expect(back.mapItemOverlays[0]).toEqual({ id: 'l1', created_at: later - 200, map_item_id: 'i1', mission_id: 'm1', overlay_id: 'o1' });
  });

  it('gives every row of a table the same columns (null where one is missing)', () => {
    const f = toFixture(rows, NOW);
    const missing = { ...f, missions: [f.missions[0], { id: 'm3', name: 'Charlie', created_at_ago: 5 }] };
    const back = fromFixture(missing, NOW);
    expect(Object.keys(back.missions[1]).sort()).toEqual(Object.keys(back.missions[0]).sort());
    expect(back.missions[1]).toMatchObject({ created_by: null, updated_at: null });
  });
});

describe('parseFixture', () => {
  it('accepts a fixture and the empty placeholder', () => {
    const f = toFixture(rows, NOW);
    expect(parseFixture(JSON.parse(formatFixture(f)))).toEqual(f);
    expect(parseFixture(EMPTY_FIXTURE)).toEqual(EMPTY_FIXTURE);
  });

  it.each([[null], [[]], [{ version: 2, missions: [], mapItems: [], overlays: [], mapItemOverlays: [] }], [{ version: 1, missions: [] }], [{ ...EMPTY_FIXTURE, missions: [{ name: 'no id' }] }]])(
    'rejects %j',
    (data) => {
      expect(parseFixture(data)).toBeNull();
    },
  );
});

it('fixtureSummary counts missions and items', () => {
  expect(fixtureSummary(toFixture(rows, NOW))).toBe('2 missions, 1 item');
  expect(fixtureSummary(EMPTY_FIXTURE)).toBe('0 missions, 0 items');
});
