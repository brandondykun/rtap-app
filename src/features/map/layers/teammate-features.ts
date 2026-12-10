import { formatAge } from '@/features/live/age';
import type { Teammate } from '@/stores/teammates';

/** A position older than this is dimmed and shows its age. */
export const STALE_AFTER_MS = 60_000;

export type TeammateFeatureCollection = {
  type: 'FeatureCollection';
  features: {
    type: 'Feature';
    id: string;
    geometry: { type: 'Point'; coordinates: [number, number] };
    properties: { hasHeading: boolean; heading: number; label: string; stale: boolean; background: boolean };
  }[];
};

/**
 * One feature per teammate with a member row (`names`: public ID to the callsign Team shows; someone not synced yet
 * isn't drawn). The direction cone turns to the heading, or is left out when there is none; a stale one is dimmed and has its
 * age under the callsign. A position from the background gets a disc with a dark centre.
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
        hasHeading: t.heading !== null,
        heading: t.heading ?? 0,
        label: stale ? `${name}\n${formatAge(age)}` : name,
        stale,
        background: t.source === 'background',
      },
    });
  }
  return { type: 'FeatureCollection', features };
}
