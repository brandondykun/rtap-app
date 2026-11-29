import { formatAge } from '@/features/live/age';
import type { Teammate } from '@/stores/teammates';

import { MAP_IMAGE_IDS } from '../images/map-images';

/** A position older than this is dimmed and shows its age. */
export const STALE_AFTER_MS = 60_000;

export type TeammateFeatureCollection = {
  type: 'FeatureCollection';
  features: {
    type: 'Feature';
    id: string;
    geometry: { type: 'Point'; coordinates: [number, number] };
    properties: { icon: string; heading: number; label: string; stale: boolean };
  }[];
};

/**
 * One feature per teammate with a member row (`names`: public ID to the callsign Team shows; someone not synced yet
 * isn't drawn). The arrow turns to the heading, or is left out when there is none; a stale one is dimmed and has its
 * age under the callsign.
 */
export function teammateFeatures(byPublicId: Record<string, Teammate>, names: ReadonlyMap<string, string>, nowMs: number): TeammateFeatureCollection {
  const features: TeammateFeatureCollection['features'] = [];
  for (const t of Object.values(byPublicId)) {
    const name = names.get(t.publicId);
    if (name === undefined) continue;
    const age = Math.max(0, nowMs - t.seenAtMs);
    const stale = age > STALE_AFTER_MS;
    features.push({
      type: 'Feature',
      id: t.publicId,
      geometry: { type: 'Point', coordinates: [t.lon, t.lat] },
      properties: {
        icon: t.heading === null ? MAP_IMAGE_IDS.teammateNoHeading : MAP_IMAGE_IDS.teammate,
        heading: t.heading ?? 0,
        label: stale ? `${name}\n${formatAge(age)}` : name,
        stale,
      },
    });
  }
  return { type: 'FeatureCollection', features };
}
