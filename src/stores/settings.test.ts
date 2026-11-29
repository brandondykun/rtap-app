import Storage from 'expo-sqlite/kv-store';

import { DEFAULT_SETTINGS, useSettings } from './settings';

beforeEach(() => {
  useSettings.setState(DEFAULT_SETTINGS);
});

describe('settings store', () => {
  it('defaults to MGRS, degrees, grid north, no override', () => {
    const s = useSettings.getState();
    expect(s.coordinateFormat).toBe('mgrs');
    expect(s.angleUnit).toBe('deg');
    expect(s.northRef).toBe('grid');
    expect(s.declinationOverrideDeg).toBeNull();
    expect(s.basemap).toBe('satellite');
  });

  it('defaults the missions sort to Recent and remembers a change', () => {
    expect(useSettings.getState().missionSort).toBe('recent');
    useSettings.getState().setMissionSort('oldest');
    expect(useSettings.getState().missionSort).toBe('oldest');
  });

  it('starts flat and toggles and persists 3D', () => {
    expect(useSettings.getState().terrain3d).toBe(false);
    useSettings.getState().toggleTerrain3d();
    expect(useSettings.getState().terrain3d).toBe(true);
    expect(JSON.parse(Storage.getItemSync('settings') ?? '{}').state).toMatchObject({ terrain3d: true });
    useSettings.getState().toggleTerrain3d();
    expect(useSettings.getState().terrain3d).toBe(false);
  });

  it('draws the grid white by default, and persists another shade', () => {
    expect(useSettings.getState().gridColor).toBe('white');
    useSettings.getState().setGridColor('dark-gray');
    expect(useSettings.getState().gridColor).toBe('dark-gray');
    expect(JSON.parse(Storage.getItemSync('settings') ?? '{}').state).toMatchObject({ gridColor: 'dark-gray' });
  });

  it('keeps terrain in 2D by default, and persists turning it off', () => {
    expect(useSettings.getState().terrainIn2d).toBe(true);
    useSettings.getState().setTerrainIn2d(false);
    expect(useSettings.getState().terrainIn2d).toBe(false);
    expect(JSON.parse(Storage.getItemSync('settings') ?? '{}').state).toMatchObject({ terrainIn2d: false });
  });

  it('defaults terrain height to 1.5 and persists a change', () => {
    expect(useSettings.getState().terrainExaggeration).toBe(1.5);
    expect(useSettings.getState().setTerrainExaggeration(2)).toBe(true);
    expect(useSettings.getState().terrainExaggeration).toBe(2);
    expect(JSON.parse(Storage.getItemSync('settings') ?? '{}').state).toMatchObject({ terrainExaggeration: 2 });
  });

  it('rejects terrain heights outside 1–3', () => {
    for (const bad of [0.9, 3.1, NaN, Infinity]) {
      expect(useSettings.getState().setTerrainExaggeration(bad)).toBe(false);
    }
    expect(useSettings.getState().terrainExaggeration).toBe(1.5);
  });

  it('sets and persists the basemap', () => {
    useSettings.getState().setBasemap('topo');
    expect(useSettings.getState().basemap).toBe('topo');
    expect(JSON.parse(Storage.getItemSync('settings') ?? '{}').state.basemap).toBe('topo');
  });

  it('sets and persists the altitude unit (meters by default)', () => {
    expect(useSettings.getState().altitudeUnit).toBe('m');
    useSettings.getState().setAltitudeUnit('ft');
    expect(useSettings.getState().altitudeUnit).toBe('ft');
    expect(JSON.parse(Storage.getItemSync('settings') ?? '{}').state).toMatchObject({ altitudeUnit: 'ft' });
  });

  it('sets and persists the zoom buttons (shown by default)', () => {
    expect(useSettings.getState().showZoomButtons).toBe(true);
    useSettings.getState().setShowZoomButtons(false);
    expect(useSettings.getState().showZoomButtons).toBe(false);
    expect(JSON.parse(Storage.getItemSync('settings') ?? '{}').state).toMatchObject({ showZoomButtons: false });
  });

  it('sets and persists keyboard suggestions (off by default)', () => {
    expect(useSettings.getState().keyboardSuggestions).toBe(false);
    useSettings.getState().setKeyboardSuggestions(true);
    expect(useSettings.getState().keyboardSuggestions).toBe(true);
    expect(JSON.parse(Storage.getItemSync('settings') ?? '{}').state).toMatchObject({ keyboardSuggestions: true });
  });

  it('shares my location by default, and persists turning it off', () => {
    expect(useSettings.getState().shareLocation).toBe(true);
    useSettings.getState().setShareLocation(false);
    expect(useSettings.getState().shareLocation).toBe(false);
    expect(JSON.parse(Storage.getItemSync('settings') ?? '{}').state).toMatchObject({ shareLocation: false });
  });

  it('has no live delete pending by default, and persists setting it', () => {
    expect(useSettings.getState().liveDeletePending).toBe(false);
    useSettings.getState().setLiveDeletePending(true);
    expect(useSettings.getState().liveDeletePending).toBe(true);
    expect(JSON.parse(Storage.getItemSync('settings') ?? '{}').state).toMatchObject({ liveDeletePending: true });
  });

  it('sets and persists long-press to add unit (off by default)', () => {
    expect(useSettings.getState().longPressAddUnit).toBe(false);
    useSettings.getState().setLongPressAddUnit(true);
    expect(useSettings.getState().longPressAddUnit).toBe(true);
    expect(JSON.parse(Storage.getItemSync('settings') ?? '{}').state).toMatchObject({ longPressAddUnit: true });
  });

  it('sets and persists the grid line strength (medium by default)', () => {
    expect(useSettings.getState().gridStrength).toBe('medium');
    useSettings.getState().setGridStrength('strong');
    expect(JSON.parse(Storage.getItemSync('settings') ?? '{}').state).toMatchObject({ gridStrength: 'strong' });
  });

  it('sets and persists minimal landscape grids (off by default)', () => {
    expect(useSettings.getState().minimalLandscapeGrids).toBe(false);
    useSettings.getState().setMinimalLandscapeGrids(true);
    expect(useSettings.getState().minimalLandscapeGrids).toBe(true);
    expect(JSON.parse(Storage.getItemSync('settings') ?? '{}').state).toMatchObject({ minimalLandscapeGrids: true });
  });

  it('sets and persists the missions account section collapsed (open by default)', () => {
    expect(useSettings.getState().accountCollapsed).toBe(false);
    useSettings.getState().setAccountCollapsed(true);
    expect(useSettings.getState().accountCollapsed).toBe(true);
    expect(JSON.parse(Storage.getItemSync('settings') ?? '{}').state).toMatchObject({ accountCollapsed: true });
  });

  it('sets and persists the center grid (shown by default)', () => {
    expect(useSettings.getState().showCenterGrid).toBe(true);
    useSettings.getState().setShowCenterGrid(false);
    expect(useSettings.getState().showCenterGrid).toBe(false);
    expect(JSON.parse(Storage.getItemSync('settings') ?? '{}').state).toMatchObject({ showCenterGrid: false });
  });

  it('sets and persists the toolbar text (shown by default)', () => {
    expect(useSettings.getState().showToolbarText).toBe(true);
    useSettings.getState().setShowToolbarText(false);
    expect(useSettings.getState().showToolbarText).toBe(false);
    expect(JSON.parse(Storage.getItemSync('settings') ?? '{}').state).toMatchObject({ showToolbarText: false });
  });

  it('sets and persists the MGRS grid (off by default) and its labels (on by default)', () => {
    expect(useSettings.getState()).toMatchObject({ showMgrsGrid: false, showGridLabels: true, showGrid100m: true });
    useSettings.getState().setShowMgrsGrid(true);
    useSettings.getState().setShowGridLabels(false);
    useSettings.getState().setShowGrid100m(false);
    expect(useSettings.getState()).toMatchObject({ showMgrsGrid: true, showGridLabels: false, showGrid100m: false });
    expect(JSON.parse(Storage.getItemSync('settings') ?? '{}').state).toMatchObject({ showMgrsGrid: true, showGridLabels: false, showGrid100m: false });
  });

  it('toggles and persists the map labels (shown by default)', () => {
    expect(useSettings.getState().showMapLabels).toBe(true);
    useSettings.getState().toggleMapLabels();
    expect(useSettings.getState().showMapLabels).toBe(false);
    expect(JSON.parse(Storage.getItemSync('settings') ?? '{}').state).toMatchObject({ showMapLabels: false });
    useSettings.getState().toggleMapLabels();
    expect(useSettings.getState().showMapLabels).toBe(true);
  });

  it('sets and persists the panel background (heavy by default)', () => {
    expect(useSettings.getState().panelBackground).toBe('heavy');
    useSettings.getState().setPanelBackground('light');
    expect(useSettings.getState().panelBackground).toBe('light');
    expect(JSON.parse(Storage.getItemSync('settings') ?? '{}').state).toMatchObject({ panelBackground: 'light' });
  });

  it('sets and persists the label text size (medium by default)', () => {
    expect(useSettings.getState().labelSize).toBe('medium');
    useSettings.getState().setLabelSize('large');
    expect(useSettings.getState().labelSize).toBe('large');
    expect(JSON.parse(Storage.getItemSync('settings') ?? '{}').state).toMatchObject({ labelSize: 'large' });
  });

  it('sets and persists the symbol size (medium by default)', () => {
    expect(useSettings.getState().symbolSize).toBe('medium');
    useSettings.getState().setSymbolSize('small');
    expect(useSettings.getState().symbolSize).toBe('small');
    expect(JSON.parse(Storage.getItemSync('settings') ?? '{}').state).toMatchObject({ symbolSize: 'small' });
  });

  it('toggles grid ↔ magnetic', () => {
    useSettings.getState().toggleGridMagnetic();
    expect(useSettings.getState().northRef).toBe('magnetic');
    useSettings.getState().toggleGridMagnetic();
    expect(useSettings.getState().northRef).toBe('grid');
  });

  it('toggles from true north to grid', () => {
    useSettings.getState().setNorthRef('true');
    useSettings.getState().toggleGridMagnetic();
    expect(useSettings.getState().northRef).toBe('grid');
  });

  it('accepts a declination override within ±180°', () => {
    expect(useSettings.getState().setDeclinationOverride(-10.5)).toBe(true);
    expect(useSettings.getState().declinationOverrideDeg).toBe(-10.5);
    expect(useSettings.getState().setDeclinationOverride(null)).toBe(true);
    expect(useSettings.getState().declinationOverrideDeg).toBeNull();
  });

  it.each([Number.NaN, 181, -200, Number.POSITIVE_INFINITY])('rejects override %p', (deg) => {
    expect(useSettings.getState().setDeclinationOverride(deg)).toBe(false);
    expect(useSettings.getState().declinationOverrideDeg).toBeNull();
  });

  it('persists to the kv store', () => {
    useSettings.getState().setAngleUnit('mil');
    const raw = Storage.getItemSync('settings');
    expect(JSON.parse(raw ?? '{}').state.angleUnit).toBe('mil');
  });

  describe('hydration', () => {
    const seed = (state: unknown) => Storage.setItemSync('settings', JSON.stringify({ state, version: 1 }));

    it.each(['name', 'most'])('a saved %s sort, no longer offered, falls back to Recent', async (sort) => {
      seed({ missionSort: sort });
      await useSettings.persist.rehydrate();
      expect(useSettings.getState().missionSort).toBe('recent');
    });

    it('loads a saved Oldest sort', async () => {
      seed({ missionSort: 'oldest' });
      await useSettings.persist.rehydrate();
      expect(useSettings.getState().missionSort).toBe('oldest');
    });

    it('loads valid persisted values, including ±180 declination, and drops the old GPS toggle', async () => {
      seed({ coordinateFormat: 'latlon', angleUnit: 'mil', northRef: 'magnetic', declinationOverrideDeg: 180, basemap: 'dark', showGps: true, altitudeUnit: 'ft' });
      await useSettings.persist.rehydrate();
      expect(useSettings.getState()).not.toHaveProperty('showGps');
      expect(useSettings.getState()).toMatchObject({
        altitudeUnit: 'ft',
        coordinateFormat: 'latlon',
        angleUnit: 'mil',
        northRef: 'magnetic',
        declinationOverrideDeg: 180,
        basemap: 'dark',
      });
      seed({ declinationOverrideDeg: -180 });
      await useSettings.persist.rehydrate();
      expect(useSettings.getState().declinationOverrideDeg).toBe(-180);
    });

    it('falls back per field for corrupt values', async () => {
      seed({ coordinateFormat: 'utm', angleUnit: 'mil', northRef: 42, declinationOverrideDeg: 181, basemap: 'streets', showGps: 'yes', altitudeUnit: 'yd' });
      await useSettings.persist.rehydrate();
      expect(useSettings.getState()).toMatchObject({
        altitudeUnit: 'm',
        coordinateFormat: 'mgrs',
        angleUnit: 'mil',
        northRef: 'grid',
        declinationOverrideDeg: null,
        basemap: 'satellite',
      });
    });

    it('loads a valid panel background and ignores an invalid one', async () => {
      seed({ panelBackground: 'solid' });
      await useSettings.persist.rehydrate();
      expect(useSettings.getState().panelBackground).toBe('solid');
      seed({ panelBackground: 'opaque' });
      await useSettings.persist.rehydrate();
      expect(useSettings.getState().panelBackground).toBe('solid');
    });

    it('loads the MGRS grid toggles and ignores invalid ones', async () => {
      seed({ showMgrsGrid: true, showGridLabels: false, showGrid100m: false });
      await useSettings.persist.rehydrate();
      expect(useSettings.getState()).toMatchObject({ showMgrsGrid: true, showGridLabels: false, showGrid100m: false });
      seed({ showMgrsGrid: 'yes', showGridLabels: 0, showGrid100m: null });
      await useSettings.persist.rehydrate();
      expect(useSettings.getState()).toMatchObject({ showMgrsGrid: true, showGridLabels: false, showGrid100m: false });
    });

    it('loads the grid color and ignores an invalid one', async () => {
      seed({ gridColor: 'black' });
      await useSettings.persist.rehydrate();
      expect(useSettings.getState().gridColor).toBe('black');
      seed({ gridColor: 'purple' });
      await useSettings.persist.rehydrate();
      expect(useSettings.getState().gridColor).toBe('black');
    });

    it('loads terrain in 2D and ignores an invalid value', async () => {
      seed({ terrainIn2d: false });
      await useSettings.persist.rehydrate();
      expect(useSettings.getState().terrainIn2d).toBe(false);
      seed({ terrainIn2d: 'no' });
      await useSettings.persist.rehydrate();
      expect(useSettings.getState().terrainIn2d).toBe(false);
    });

    it('ignores an invalid persisted terrain height', async () => {
      seed({ terrainExaggeration: 7 });
      await useSettings.persist.rehydrate();
      expect(useSettings.getState().terrainExaggeration).toBe(1.5);
    });

    it('survives unparseable JSON', async () => {
      Storage.setItemSync('settings', '{not json');
      await useSettings.persist.rehydrate();
      expect(useSettings.getState().coordinateFormat).toBe('mgrs');
    });
  });


  it('shows line distances by default, and toggles and persists them', () => {
    expect(useSettings.getState().showLineDistances).toBe(true);
    useSettings.getState().setShowLineDistances(false);
    expect(useSettings.getState().showLineDistances).toBe(false);
    expect(JSON.parse(Storage.getItemSync('settings') ?? '{}').state.showLineDistances).toBe(false);
  });
});
