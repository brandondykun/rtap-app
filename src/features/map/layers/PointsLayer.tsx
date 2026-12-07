import { ShapeSource, SymbolLayer } from '@rnmapbox/maps';
import { useMemo, type ComponentProps } from 'react';

import { observeMissionItems, type MapItemSnapshot } from '@/features/map-items/repository';
import { observeMapHiddenItemIds } from '@/features/overlays/repository';
import { pointCoord } from '@/features/map-items/geometry';
import { createPointFeatureSelector, hiddenFilter } from '@/features/map-items/selectors';
import type { ItemRef } from '@/features/symbology/categories';
import { useObservable } from '@/hooks/use-observable';
import { useCommandContext } from '@/lib/db/command-context-provider';
import type { LatLon } from '@/lib/geo/types';
import { useSettings } from '@/stores/settings';
import { useTheme } from '@/theme/ThemeProvider';

import { nearestFeature, SYMBOL_HITBOX } from './nearest-feature';
import { useOpSymbolStyle } from './op-symbol-scale';
import { makePointLabelStyle, makePointSymbolStyle } from './styles';
import { useLabelTextSize } from './use-label-text-size';
import { useSymbolScale } from './use-symbol-scale';

type LayerFilter = ComponentProps<typeof SymbolLayer>['filter'];

/**
 * Labels show from this zoom in (about 5 km across a phone). Further out they would crowd each other,
 * and placing thousands of them on every pan is what makes the map lag; the symbols always show.
 */
export const POINT_LABEL_MIN_ZOOM = 13;

const NO_ITEMS: MapItemSnapshot[] = [];
const NO_IDS: string[] = [];

/** All mission points in one ShapeSource; hidden items are filtered out, never removed. */
/** `at` is where the user tapped (used when picking a location on the map); `itemAt` is the symbol's own coordinate (for snapping). */
type Props = {
  missionId: string;
  excludeId?: string | null;
  onItemPress?: (id: string, at: LatLon, item: ItemRef, itemAt: LatLon | null) => void;
};

export function PointsLayer({ missionId, excludeId = null, onItemPress }: Props) {
  const ctx = useCommandContext();
  const { colors } = useTheme();
  const allItems = useObservable(() => observeMissionItems(ctx.db, missionId), NO_ITEMS, [ctx, missionId]);
  // Hidden one by one, or by their overlays.
  const hiddenQ = useObservable<string[] | null>(() => observeMapHiddenItemIds(ctx.db, missionId), null, [ctx, missionId]);
  const hiddenIds = hiddenQ ?? NO_IDS;
  // Nothing drawn until what's hidden is known, so a hidden item never shows for a moment first.
  const items = hiddenQ === null ? NO_ITEMS : allItems;
  const select = useMemo(() => createPointFeatureSelector(), []);
  const shape = useMemo(() => select(items), [select, items]);
  const filter = useMemo(() => hiddenFilter(excludeId ? [...hiddenIds, excludeId] : hiddenIds) as unknown as LayerFilter, [hiddenIds, excludeId]);
  const showLabels = useSettings((s) => s.showMapLabels);
  const labelSize = useLabelTextSize();
  const symbolScale = useSymbolScale();
  const labelStyle = useMemo(
    () => ({ ...makePointLabelStyle(colors, labelSize, symbolScale), visibility: showLabels ? 'visible' : 'none' }) as const,
    [colors, showLabels, labelSize, symbolScale],
  );
  const symbolStyle = useOpSymbolStyle(useMemo(() => makePointSymbolStyle(symbolScale), [symbolScale]));
  const opLabelStyle = useOpSymbolStyle(labelStyle);

  return (
    <ShapeSource
      id="points"
      shape={shape}
      // A tight tap box, and of the symbols it touches the one nearest the finger: close units stay pickable.
      hitbox={SYMBOL_HITBOX}
      onPress={(e) => {
        const at = { lat: e.coordinates.latitude, lon: e.coordinates.longitude };
        const feature = nearestFeature(e.features, at);
        const props = feature?.properties;
        const id = props?.id;
        const sidc = typeof props?.sidc === 'string' ? props.sidc : null;
        // Snap to the stored coordinate: rendered geometry is quantized to the tile at the current zoom.
        const stored = typeof id === 'string' ? items.find((i) => i.id === id) : undefined;
        const g = feature?.geometry;
        const itemAt = (stored ? pointCoord(stored.geometry) : null) ?? (g?.type === 'Point' ? { lat: g.coordinates[1], lon: g.coordinates[0] } : null);
        if (typeof id === 'string') onItemPress?.(id, at, { kind: 'point', sidc }, itemAt);
      }}>
      <SymbolLayer id="points-symbols" style={symbolStyle} filter={filter} />
      <SymbolLayer id="points-labels" style={opLabelStyle} filter={filter} minZoomLevel={POINT_LABEL_MIN_ZOOM} />
    </ShapeSource>
  );
}
