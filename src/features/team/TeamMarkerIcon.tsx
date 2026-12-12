import type { ReactElement } from 'react';
import { Image, type ImageSourcePropType, View } from 'react-native';

import { SELF_DISC, SELF_ICON_SIZE, TEAMMATE_ICON_SCALE, TEAMMATE_ICON_SIZE } from '@/features/map/images/map-image-specs';
import { MAP_IMAGES, MAP_IMAGE_IDS } from '@/features/map/images/map-images';

import type { MarkerState } from './roster';

/** The marker's disc, ring included, across: every state is drawn this size in the list. */
export const MARKER_DISC = 19;
/** The map dims a stale marker to this (the symbol layer's iconOpacity). */
const STALE_OPACITY = 0.5;

/**
 * How large to draw a marker image so its disc is `MARKER_DISC` across. The images keep room around the disc for the
 * map's direction cone (the disc is about a third of the canvas), so the list draws them larger and crops to the disc.
 * From the same numbers scripts/build-map-images.ts draws them with: the ring is a stroke centred on the radius.
 */
export function markerImageSize(canvas: number, radius: number, ring: number): number {
  return (MARKER_DISC * canvas) / (2 * (radius + ring / 2));
}

const TEAMMATE_IMAGE = markerImageSize(TEAMMATE_ICON_SIZE, SELF_DISC.radius * TEAMMATE_ICON_SCALE, SELF_DISC.ring * TEAMMATE_ICON_SCALE);
const SELF_IMAGE = markerImageSize(SELF_ICON_SIZE, SELF_DISC.radius, SELF_DISC.ring);
/** Your own marker as the map draws it, disc and arrow, without the view cone (which wouldn't crop cleanly): built with the map's images. */
export const SELF_ARROW: ImageSourcePropType = require('../../../assets/map/self-arrow.png');

/** A teammate's map marker at list size, so the menu shows the same marker and state as the map. Decorative: the row reads the status. */
export function TeamMarkerIcon({ state }: { state: MarkerState | 'you' }): ReactElement {
  const testID = `team-marker-${state}`;
  if (state === 'none') {
    return <View testID={testID} accessible={false} importantForAccessibility="no" style={{ width: MARKER_DISC, height: MARKER_DISC }} className="rounded-full border-2 border-text-muted" />;
  }
  const source: ImageSourcePropType =
    // MAP_IMAGES is typed for Mapbox, but every entry is a require()d asset, which an RN Image takes as is.
    state === 'you' ? SELF_ARROW : (MAP_IMAGES[state === 'live' || state === 'stale-live' ? MAP_IMAGE_IDS.teammate : MAP_IMAGE_IDS.teammateHollow] as ImageSourcePropType);
  const size = state === 'you' ? SELF_IMAGE : TEAMMATE_IMAGE;
  const opacity = state === 'stale-live' || state === 'stale-background' ? STALE_OPACITY : 1;
  // The frame crops the image's empty margin (no rounded corners: Android clips late children of a rounded clip badly).
  return (
    <View accessible={false} importantForAccessibility="no" style={{ width: MARKER_DISC, height: MARKER_DISC }} className="items-center justify-center overflow-hidden">
      <Image testID={testID} accessible={false} importantForAccessibility="no" source={source} style={{ width: size, height: size, opacity }} />
    </View>
  );
}
