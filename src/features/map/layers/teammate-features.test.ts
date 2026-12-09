import type { Teammate } from '@/stores/teammates';

import { STALE_AFTER_MS, teammateFeatures } from './teammate-features';

const NOW = 1_000_000;
const mate = (publicId: string, over: Partial<Teammate> = {}): Teammate => ({ publicId, lat: 38.9, lon: -77, heading: 90, accuracy: 5, seenAtMs: NOW - 5_000, source: 'live', ...over });
const names = new Map([
  ['a', 'ALPHA'],
  ['b', 'BRAVO'],
]);

describe('teammateFeatures', () => {
  it('makes one feature per teammate, labelled with their callsign, with their heading for the direction marker', () => {
    const { features } = teammateFeatures({ a: mate('a'), b: mate('b', { heading: 270 }) }, names, NOW);
    expect(features).toHaveLength(2);
    expect(features[0]).toMatchObject({ id: 'a', geometry: { type: 'Point', coordinates: [-77, 38.9] }, properties: { hasHeading: true, heading: 90, label: 'ALPHA', stale: false } });
    expect(features[1].properties).toMatchObject({ heading: 270, label: 'BRAVO' });
  });

  it('leaves the direction marker off when the heading is not known', () => {
    const { features } = teammateFeatures({ a: mate('a', { heading: null }) }, names, NOW);
    expect(features[0].properties).toMatchObject({ hasHeading: false, heading: 0 });
  });

  it('keeps a position up to 60 s old as it is', () => {
    const { features } = teammateFeatures({ a: mate('a', { seenAtMs: NOW - STALE_AFTER_MS }) }, names, NOW);
    expect(features[0].properties).toMatchObject({ stale: false, label: 'ALPHA' });
  });

  it('dims one older than 60 s and puts its age under the callsign', () => {
    const { features } = teammateFeatures({ a: mate('a', { seenAtMs: NOW - 61_000 }), b: mate('b', { seenAtMs: NOW - 300_000 }) }, names, NOW);
    expect(features[0].properties).toMatchObject({ stale: true, label: 'ALPHA\n1 min ago' });
    expect(features[1].properties).toMatchObject({ stale: true, label: 'BRAVO\n5 min ago' });
  });

  it('skips a teammate with no member row yet', () => {
    const { features } = teammateFeatures({ a: mate('a'), z: mate('z') }, names, NOW);
    expect(features.map((f) => f.id)).toEqual(['a']);
  });

  it('never shows a negative age when the clock is a little behind', () => {
    const { features } = teammateFeatures({ a: mate('a', { seenAtMs: NOW + 2_000 }) }, names, NOW);
    expect(features[0].properties.stale).toBe(false);
  });

  it('marks a teammate whose last position came from the background, and keeps that when stale', () => {
    const { features } = teammateFeatures(
      { a: mate('a', { source: 'background' }), b: mate('b', { source: 'background', seenAtMs: NOW - 300_000 }), c: mate('c') },
      new Map([...names, ['c', 'CHARLIE']]),
      NOW,
    );
    expect(features[0].properties).toMatchObject({ background: true, stale: false });
    expect(features[1].properties).toMatchObject({ background: true, stale: true });
    expect(features[2].properties.background).toBe(false);
  });
});
