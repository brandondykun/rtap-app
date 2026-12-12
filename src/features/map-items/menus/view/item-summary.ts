import { typeLabel, type ItemCategory } from '@/features/symbology/categories';
import { AFFILIATION_LABELS, decomposeSidc, ECHELONS, SYMBOL_SET_LABELS, symbolSetOf, UNIT_TYPES, UNSPECIFIED_UNIT, type Affiliation } from '@/features/symbology/presets';

import type { MapItemSnapshot } from '../../repository';
import { rangeFieldsForSidc, ringRadiusM } from '../../unit-ranges';

const UNKNOWN = 'Unknown';

/**
 * "Hostile · Land · Armor · Platoon" (unspecified parts left out), "Friendly · Air · Drone" (air and dismounted units have no echelon), plus the
 * affiliation so the title can color its first word. The set comes second, so a long type never cuts it off: a hostile
 * dismounted individual's frame looks like a land unit's.
 */
export function unitSubtitle(sidc: string | null): { affiliation: Affiliation | null; text: string; head: string; detail: string | null } {
  const parts = sidc ? decomposeSidc(sidc) : null;
  if (!parts) return { affiliation: null, text: UNKNOWN, head: UNKNOWN, detail: null };
  const set = symbolSetOf(parts.unitType);
  // Shown as two lines, "Hostile · Dismounted" over "Special operations forces", so a long type wraps, never cut off.
  const head = `${AFFILIATION_LABELS[parts.affiliation]} · ${SYMBOL_SET_LABELS[set]}`;
  // An unspecified type or echelon says nothing, so it is left out (and the second line with both).
  const type = parts.unitType === UNSPECIFIED_UNIT[set] ? null : (UNIT_TYPES.find((t) => t.id === parts.unitType)?.label ?? UNKNOWN);
  const echelon = parts.echelon === 'unspecified' ? null : (ECHELONS.find((e) => e.id === parts.echelon)?.label ?? UNKNOWN);
  const detail = [type, echelon].filter(Boolean).join(' · ') || null;
  return { affiliation: parts.affiliation, text: detail ? `${head} · ${detail}` : head, head, detail };
}

export function pointSubtitle(sidc: string | null): string {
  return typeLabel(sidc) ?? UNKNOWN;
}

/** The header's screen-reader name: "FRD-2, Friendly · Armor · Platoon, hidden". */
export function itemAccessibleTitle(category: ItemCategory, item: Pick<MapItemSnapshot, 'name' | 'sidc'>, hidden: boolean): string {
  const subtitle = category === 'unit' ? unitSubtitle(item.sidc).text : pointSubtitle(item.sidc);
  return `${item.name}, ${subtitle}${hidden ? ', hidden' : ''}`;
}

/**
 * The unit's ranges as text, under a title that counts them: `RANGE RINGS` once both of an air defense unit's ranges are
 * set, else `RANGE RING`. Null for units that cannot have a ring.
 */
export function ringSummary(
  item: Pick<MapItemSnapshot, 'sidc' | 'threatRangeM' | 'horizontalRangeM' | 'verticalRangeFt'>,
): { title: 'RANGE RING' | 'RANGE RINGS'; text: string; parts: RingPart[] } | null {
  const fields = rangeFieldsForSidc(item.sidc);
  if (fields.length === 0) return null;
  const radius = ringRadiusM(item);
  const parts: (RingPart | null)[] =
    fields.length === 1
      ? [radius === null ? null : { kind: 'distance', text: `${radius} m` }]
      : [radius === null ? null : { kind: 'distance', text: `↔ ${radius} m` }, item.verticalRangeFt === null ? null : { kind: 'altitude', text: `↕ ${item.verticalRangeFt} ft` }];
  const set = parts.filter((p): p is RingPart => p !== null);
  return { title: set.length > 1 ? 'RANGE RINGS' : 'RANGE RING', text: set.length ? set.map((p) => p.text).join(' · ') : NO_RANGE, parts: set };
}

/** One range of a ring summary: the reach across (a distance) or up (an altitude), for its value color. */
export type RingPart = { kind: 'distance' | 'altitude'; text: string };

const NO_RANGE = 'No range set — Edit to add';
