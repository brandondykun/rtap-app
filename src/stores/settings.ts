import Storage from 'expo-sqlite/kv-store';
import { create } from 'zustand';
import { createJSONStorage, persist, type StateStorage } from 'zustand/middleware';

import type { AngleUnit, NorthRef } from '@/lib/geo/types';
import { GRID_SHADES, type GridShade } from '@/theme/tokens';

export type CoordinateFormat = 'mgrs' | 'latlon';
/** Mapbox basemap styles offered in Settings. */
export type Basemap = 'satellite' | 'hybrid' | 'topo' | 'dark';
export const BASEMAPS: readonly Basemap[] = ['satellite', 'hybrid', 'topo', 'dark'];
export type AltitudeUnit = 'm' | 'ft';
/** Text size of the name labels on map items. */
export type LabelSize = 'small' | 'medium' | 'large';
/** Size of the unit and point symbols on the map. */
export type SymbolSize = 'small' | 'medium' | 'large';
export type MissionSort = 'recent' | 'oldest';
/** How dark the see-through panels over the map are (toolbar, readouts, map buttons, bars, toasts). */
export type PanelBackground = 'clear' | 'light' | 'heavy' | 'solid';
export const PANEL_BACKGROUNDS: readonly PanelBackground[] = ['clear', 'light', 'heavy', 'solid'];
export const MISSION_SORTS: readonly MissionSort[] = ['recent', 'oldest'];
/** Which missions the Missions list shows: every one, those shared with anyone else, or the user's own personal ones. */
/** Missions' filter: every mission, or one group (Hosting, Joined, Local). A filter saved before the groups reads as All. */
export type MissionFilter = 'all' | 'hosting' | 'joined' | 'local';
export const MISSION_FILTERS: readonly MissionFilter[] = ['all', 'hosting', 'joined', 'local'];
/** How bold the MGRS grid lines are: wider and less see-through from light to strong. */
export type GridStrength = 'light' | 'medium' | 'strong';
export const GRID_STRENGTHS: readonly GridStrength[] = ['light', 'medium', 'strong'];

type SettingsValues = {
  coordinateFormat: CoordinateFormat;
  angleUnit: AngleUnit;
  northRef: NorthRef;
  /** Manual declination in degrees (east positive); null = use the WMM model. */
  declinationOverrideDeg: number | null;
  basemap: Basemap;
  altitudeUnit: AltitudeUnit;
  /** Distance chips between the points of the line being viewed or edited. */
  showLineDistances: boolean;
  /** The zoom in / zoom out buttons on the map (pinch still zooms). */
  showZoomButtons: boolean;
  /** Long-press on the map adds an enemy unit (or moves the one being added or edited, or adds a drawing point); off ignores long-press. */
  longPressAddUnit: boolean;
  /** The keyboard's suggestion strip (autocorrect, spell check, AutoFill) on text fields; off by default, it takes room. */
  keyboardSuggestions: boolean;
  /** Your live position goes to the team while a shared mission is open (signed-in accounts with live locations). */
  shareLocation: boolean;
  /** A shared position still has to be removed from the server (it could not be reached when sharing was turned off). */
  liveDeletePending: boolean;
  /** The crosshair (map center) readout card. */
  showCenterGrid: boolean;
  /** Landscape: the readout shows only the center grid and yours, no distance, bearing, altitude or accuracy. */
  minimalLandscapeGrids: boolean;
  /** Labels under the toolbar icons; off leaves icons only. */
  showToolbarText: boolean;
  /** MGRS grid lines over the map. */
  showMgrsGrid: boolean;
  /** Numbers on the MGRS grid lines, and grid zone and 100 km square names. */
  showGridLabels: boolean;
  /** 100 m MGRS grid lines when zoomed in close; off stops at 1 km lines. */
  showGrid100m: boolean;
  /** The shade the MGRS grid lines and labels draw in. */
  gridColor: GridShade;
  /** How bold the grid lines are (light is the old, faint look). */
  gridStrength: GridStrength;
  /** Name labels on saved units, points, lines and polygons (the LABELS toolbar toggle). */
  showMapLabels: boolean;
  /** Tilted map with raised terrain and a sky (the 3D toolbar toggle). */
  terrain3d: boolean;
  /** Terrain height multiplier in 3D, 1–3. */
  terrainExaggeration: number;
  /** Terrain raised at true scale in 2D; off lays it flat in 2D (3D still uses `terrainExaggeration`). */
  terrainIn2d: boolean;
  labelSize: LabelSize;
  symbolSize: SymbolSize;
  missionSort: MissionSort;
  /** Missions' All / Hosting / Joined / Local filter. */
  missionFilter: MissionFilter;
  /** The account section at the top of the missions (who is signed in, or the sign-in prompt) folded down to a chip or rail. */
  accountCollapsed: boolean;
  /** Missions' share box (Sign in, then See plans, to share a first mission) was closed. */
  shareNudgeDismissed: boolean;
  panelBackground: PanelBackground;
};

type SettingsActions = {
  setCoordinateFormat: (format: CoordinateFormat) => void;
  setAngleUnit: (unit: AngleUnit) => void;
  setNorthRef: (ref: NorthRef) => void;
  setBasemap: (basemap: Basemap) => void;
  setAltitudeUnit: (unit: AltitudeUnit) => void;
  setShowLineDistances: (show: boolean) => void;
  setShowZoomButtons: (show: boolean) => void;
  setLongPressAddUnit: (on: boolean) => void;
  setKeyboardSuggestions: (on: boolean) => void;
  setShareLocation: (on: boolean) => void;
  setLiveDeletePending: (v: boolean) => void;
  setShowCenterGrid: (show: boolean) => void;
  setMinimalLandscapeGrids: (on: boolean) => void;
  setShowToolbarText: (show: boolean) => void;
  setShowMgrsGrid: (show: boolean) => void;
  setShowGridLabels: (show: boolean) => void;
  setShowGrid100m: (show: boolean) => void;
  setGridColor: (shade: GridShade) => void;
  setGridStrength: (strength: GridStrength) => void;
  toggleMapLabels: () => void;
  toggleTerrain3d: () => void;
  /** Returns false (and changes nothing) unless finite and within 1–3. */
  setTerrainExaggeration: (x: number) => boolean;
  setTerrainIn2d: (on: boolean) => void;
  setLabelSize: (size: LabelSize) => void;
  setSymbolSize: (size: SymbolSize) => void;
  setMissionSort: (sort: MissionSort) => void;
  setMissionFilter: (filter: MissionFilter) => void;
  setAccountCollapsed: (collapsed: boolean) => void;
  setShareNudgeDismissed: (dismissed: boolean) => void;
  setPanelBackground: (level: PanelBackground) => void;
  /** One-tap toggle used by the readout: grid ↔ magnetic (true north goes to grid). */
  toggleGridMagnetic: () => void;
  /** Returns false (and changes nothing) for non-finite values or |deg| > 180. */
  setDeclinationOverride: (deg: number | null) => boolean;
};

export type SettingsState = SettingsValues & SettingsActions;

export const DEFAULT_SETTINGS: SettingsValues = {
  coordinateFormat: 'mgrs',
  angleUnit: 'deg',
  northRef: 'grid',
  declinationOverrideDeg: null,
  basemap: 'satellite',
  altitudeUnit: 'm',
  showLineDistances: true,
  showZoomButtons: true,
  longPressAddUnit: false,
  keyboardSuggestions: false,
  shareLocation: true,
  liveDeletePending: false,
  showCenterGrid: true,
  minimalLandscapeGrids: false,
  showToolbarText: true,
  showMgrsGrid: false,
  showGridLabels: true,
  showGrid100m: true,
  gridColor: 'white',
  gridStrength: 'medium',
  showMapLabels: true,
  terrain3d: false,
  terrainExaggeration: 1.5,
  terrainIn2d: true,
  labelSize: 'medium',
  symbolSize: 'medium',
  missionSort: 'recent',
  missionFilter: 'all',
  accountCollapsed: false,
  shareNudgeDismissed: false,
  panelBackground: 'heavy',
};

const syncStorage: StateStorage = {
  getItem: (key) => Storage.getItemSync(key),
  setItem: (key, value) => Storage.setItemSync(key, value),
  removeItem: (key) => void Storage.removeItemSync(key),
};

function pick<T>(value: unknown, allowed: readonly T[], fallback: T): T {
  return allowed.includes(value as T) ? (value as T) : fallback;
}

function validExaggeration(x: unknown): x is number {
  return typeof x === 'number' && Number.isFinite(x) && x >= 1 && x <= 3;
}

/** Validates persisted values field by field; anything invalid keeps the current value. */
function mergePersisted(persisted: unknown, current: SettingsState): SettingsState {
  const p = (persisted && typeof persisted === 'object' ? persisted : {}) as Record<string, unknown>;
  const decl = p.declinationOverrideDeg;
  return {
    ...current,
    coordinateFormat: pick(p.coordinateFormat, ['mgrs', 'latlon'], current.coordinateFormat),
    angleUnit: pick(p.angleUnit, ['deg', 'mil'], current.angleUnit),
    northRef: pick(p.northRef, ['true', 'grid', 'magnetic'], current.northRef),
    declinationOverrideDeg:
      decl === null || (typeof decl === 'number' && Number.isFinite(decl) && Math.abs(decl) <= 180)
        ? decl
        : current.declinationOverrideDeg,
    basemap: pick(p.basemap, BASEMAPS, current.basemap),
    altitudeUnit: pick(p.altitudeUnit, ['m', 'ft'], current.altitudeUnit),
    showLineDistances: typeof p.showLineDistances === 'boolean' ? p.showLineDistances : current.showLineDistances,
    showZoomButtons: typeof p.showZoomButtons === 'boolean' ? p.showZoomButtons : current.showZoomButtons,
    longPressAddUnit: typeof p.longPressAddUnit === 'boolean' ? p.longPressAddUnit : current.longPressAddUnit,
    keyboardSuggestions: typeof p.keyboardSuggestions === 'boolean' ? p.keyboardSuggestions : current.keyboardSuggestions,
    shareLocation: typeof p.shareLocation === 'boolean' ? p.shareLocation : current.shareLocation,
    liveDeletePending: typeof p.liveDeletePending === 'boolean' ? p.liveDeletePending : current.liveDeletePending,
    showCenterGrid: typeof p.showCenterGrid === 'boolean' ? p.showCenterGrid : current.showCenterGrid,
    minimalLandscapeGrids: typeof p.minimalLandscapeGrids === 'boolean' ? p.minimalLandscapeGrids : current.minimalLandscapeGrids,
    showToolbarText: typeof p.showToolbarText === 'boolean' ? p.showToolbarText : current.showToolbarText,
    showMgrsGrid: typeof p.showMgrsGrid === 'boolean' ? p.showMgrsGrid : current.showMgrsGrid,
    showGridLabels: typeof p.showGridLabels === 'boolean' ? p.showGridLabels : current.showGridLabels,
    showGrid100m: typeof p.showGrid100m === 'boolean' ? p.showGrid100m : current.showGrid100m,
    gridColor: pick(p.gridColor, GRID_SHADES, current.gridColor),
    gridStrength: pick(p.gridStrength, GRID_STRENGTHS, current.gridStrength),
    showMapLabels: typeof p.showMapLabels === 'boolean' ? p.showMapLabels : current.showMapLabels,
    terrain3d: typeof p.terrain3d === 'boolean' ? p.terrain3d : current.terrain3d,
    terrainExaggeration: validExaggeration(p.terrainExaggeration) ? p.terrainExaggeration : current.terrainExaggeration,
    terrainIn2d: typeof p.terrainIn2d === 'boolean' ? p.terrainIn2d : current.terrainIn2d,
    labelSize: pick(p.labelSize, ['small', 'medium', 'large'], current.labelSize),
    symbolSize: pick(p.symbolSize, ['small', 'medium', 'large'], current.symbolSize),
    missionSort: pick(p.missionSort, MISSION_SORTS, current.missionSort),
    missionFilter: pick(p.missionFilter, MISSION_FILTERS, current.missionFilter),
    accountCollapsed: typeof p.accountCollapsed === 'boolean' ? p.accountCollapsed : current.accountCollapsed,
    shareNudgeDismissed: typeof p.shareNudgeDismissed === 'boolean' ? p.shareNudgeDismissed : current.shareNudgeDismissed,
    panelBackground: pick(p.panelBackground, PANEL_BACKGROUNDS, current.panelBackground),
  };
}

export const useSettings = create<SettingsState>()(
  persist(
    (set, get) => ({
      ...DEFAULT_SETTINGS,
      setCoordinateFormat: (coordinateFormat) => set({ coordinateFormat }),
      setAngleUnit: (angleUnit) => set({ angleUnit }),
      setNorthRef: (northRef) => set({ northRef }),
      setBasemap: (basemap) => set({ basemap }),
      setAltitudeUnit: (altitudeUnit) => set({ altitudeUnit }),
      setShowLineDistances: (showLineDistances) => set({ showLineDistances }),
      setShowZoomButtons: (showZoomButtons) => set({ showZoomButtons }),
      setLongPressAddUnit: (longPressAddUnit) => set({ longPressAddUnit }),
      setKeyboardSuggestions: (keyboardSuggestions) => set({ keyboardSuggestions }),
      setShareLocation: (shareLocation) => set({ shareLocation }),
      setLiveDeletePending: (liveDeletePending) => set({ liveDeletePending }),
      setShowCenterGrid: (showCenterGrid) => set({ showCenterGrid }),
      setMinimalLandscapeGrids: (minimalLandscapeGrids) => set({ minimalLandscapeGrids }),
      setShowToolbarText: (showToolbarText) => set({ showToolbarText }),
      setShowMgrsGrid: (showMgrsGrid) => set({ showMgrsGrid }),
      setShowGridLabels: (showGridLabels) => set({ showGridLabels }),
      setShowGrid100m: (showGrid100m) => set({ showGrid100m }),
      setGridColor: (gridColor) => set({ gridColor }),
      setGridStrength: (gridStrength) => set({ gridStrength }),
      toggleMapLabels: () => set({ showMapLabels: !get().showMapLabels }),
      toggleTerrain3d: () => set({ terrain3d: !get().terrain3d }),
      setTerrainExaggeration: (x) => {
        if (!validExaggeration(x)) return false;
        set({ terrainExaggeration: x });
        return true;
      },
      setTerrainIn2d: (terrainIn2d) => set({ terrainIn2d }),
      setLabelSize: (labelSize) => set({ labelSize }),
      setSymbolSize: (symbolSize) => set({ symbolSize }),
      setMissionSort: (missionSort) => set({ missionSort }),
      setMissionFilter: (missionFilter) => set({ missionFilter }),
      setAccountCollapsed: (accountCollapsed) => set({ accountCollapsed }),
      setShareNudgeDismissed: (shareNudgeDismissed) => set({ shareNudgeDismissed }),
      setPanelBackground: (panelBackground) => set({ panelBackground }),
      toggleGridMagnetic: () => set({ northRef: get().northRef === 'grid' ? 'magnetic' : 'grid' }),
      setDeclinationOverride: (deg) => {
        if (deg !== null && (!Number.isFinite(deg) || Math.abs(deg) > 180)) return false;
        set({ declinationOverrideDeg: deg });
        return true;
      },
    }),
    {
      name: 'settings',
      version: 1,
      storage: createJSONStorage(() => syncStorage),
      merge: mergePersisted,
      partialize: ({ coordinateFormat, angleUnit, northRef, declinationOverrideDeg, basemap, altitudeUnit, showLineDistances, showZoomButtons, longPressAddUnit, keyboardSuggestions, shareLocation, liveDeletePending, showCenterGrid, minimalLandscapeGrids, showToolbarText, showMgrsGrid, showGridLabels, showGrid100m, gridColor, gridStrength, showMapLabels, terrain3d, terrainExaggeration, terrainIn2d, labelSize, symbolSize, missionSort, missionFilter, accountCollapsed, shareNudgeDismissed, panelBackground }) => ({
        coordinateFormat,
        angleUnit,
        northRef,
        declinationOverrideDeg,
        basemap,
        altitudeUnit,
        showLineDistances,
        showZoomButtons,
        longPressAddUnit,
        keyboardSuggestions,
        shareLocation,
        liveDeletePending,
        showCenterGrid,
        minimalLandscapeGrids,
        showToolbarText,
        showMgrsGrid,
        showGridLabels,
        showGrid100m,
        gridColor,
        gridStrength,
        showMapLabels,
        terrain3d,
        terrainExaggeration,
        terrainIn2d,
        labelSize,
        symbolSize,
        missionSort,
        missionFilter,
        accountCollapsed,
        shareNudgeDismissed,
        panelBackground,
      }),
    },
  ),
);
