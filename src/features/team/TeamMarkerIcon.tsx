import type { ReactElement } from 'react';
import { Image, type ImageSourcePropType, View } from 'react-native';

import { SELF_DISC, SELF_ICON_SIZE } from '@/features/map/images/map-image-specs';
import { RoleSymbolImage } from '@/features/symbology/RoleSymbolImage';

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

const SELF_IMAGE = markerImageSize(SELF_ICON_SIZE, SELF_DISC.radius, SELF_DISC.ring);
/** Your own marker as the map draws it, disc and arrow, without the view cone (which wouldn't crop cleanly): built with the map's images. */
export const SELF_ARROW: ImageSourcePropType = require('../../../assets/map/self-arrow.png');

/** A teammate's role symbol in the list: this box, wider than the disc, so the callsigns beside every marker line up. */
export const MARKER_BOX = { width: 30, height: 24 } as const;

/**
 * A member's map marker at list size, so the menu shows what the map shows. Your own is the self arrow; a teammate is
 * their role symbol, dimmed when their position is old or they aren't sharing. Decorative: the row reads the status.
 */
export function TeamMarkerIcon({ state, sidc }: { state: MarkerState | 'you'; sidc?: string }): ReactElement {
  const testID = `team-marker-${state}`;
  if (state !== 'you') {
    const opacity = state === 'live' || state === 'background' ? 1 : STALE_OPACITY;
    return (
      <View testID={testID} accessible={false} importantForAccessibility="no" style={{ width: MARKER_BOX.width, height: MARKER_BOX.height, opacity }} className="items-center justify-center">
        {sidc ? <RoleSymbolImage sidc={sidc} width={MARKER_BOX.width} height={MARKER_BOX.height} /> : null}
      </View>
    );
  }
  // The frame crops the image's empty margin (no rounded corners: Android clips late children of a rounded clip badly).
  return (
    <View accessible={false} importantForAccessibility="no" style={{ width: MARKER_BOX.width, height: MARKER_BOX.height }} className="items-center justify-center">
      <View style={{ width: MARKER_DISC, height: MARKER_DISC }} className="items-center justify-center overflow-hidden">
        <Image testID={testID} accessible={false} importantForAccessibility="no" source={SELF_ARROW} style={{ width: SELF_IMAGE, height: SELF_IMAGE, opacity: 1 }} />
      </View>
    </View>
  );
}
