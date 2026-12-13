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
    properties: { sidc: string; hasHeading: boolean; heading: number; label: string; stale: boolean };
  }[];
};

/**
 * One feature per teammate with a member row (`members`: public ID to the callsign Team shows and their role symbol;
 * someone not synced yet isn't drawn). The direction cone turns to the heading, or is left out when there is none; a
 * stale one is dimmed and has its age under the callsign. Whether it came from the background shows only in the Team menu.
 */
export function teammateFeatures(byPublicId: Record<string, Teammate>, members: ReadonlyMap<string, { name: string; sidc: string }>, nowMs: number): TeammateFeatureCollection {
  const features: TeammateFeatureCollection['features'] = [];
  for (const t of Object.values(byPublicId)) {
    const member = members.get(t.publicId);
    if (member === undefined) continue;
    const { name, sidc } = member;
    const age = Math.max(0, nowMs - t.seenAtMs);
    const stale = age > STALE_AFTER_MS;
    features.push({
      type: 'Feature',
      id: t.publicId,
      geometry: { type: 'Point', coordinates: [t.lon, t.lat] },
      properties: {
        sidc,
        hasHeading: t.heading !== null,
        heading: t.heading ?? 0,
        label: stale ? `${name}\n${formatAge(age)}` : name,
        stale,
      },
    });
  }
  return { type: 'FeatureCollection', features };
}
