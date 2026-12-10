import type { ReactElement } from 'react';
import { Image, type ImageSourcePropType, View } from 'react-native';

import { MAP_IMAGES, MAP_IMAGE_IDS } from '@/features/map/images/map-images';

import type { MarkerState } from './roster';

const SIZE = 24;
/** The map dims a stale marker to this (the symbol layer's iconOpacity). */
const STALE_OPACITY = 0.5;

/** A teammate's map marker at list size, so the menu shows the same marker and state as the map. Decorative: the row reads the status. */
export function TeamMarkerIcon({ state }: { state: MarkerState | 'you' }): ReactElement {
  const testID = `team-marker-${state}`;
  if (state === 'none') {
    return <View testID={testID} accessible={false} importantForAccessibility="no" style={{ width: SIZE, height: SIZE }} className="rounded-full border-2 border-text-muted" />;
  }
  const id = state === 'you' ? MAP_IMAGE_IDS.selfNoHeading : state === 'live' || state === 'stale-live' ? MAP_IMAGE_IDS.teammate : MAP_IMAGE_IDS.teammateHollow;
  const opacity = state === 'stale-live' || state === 'stale-background' ? STALE_OPACITY : 1;
  return <Image testID={testID} accessible={false} importantForAccessibility="no" source={MAP_IMAGES[id] as ImageSourcePropType} style={{ width: SIZE, height: SIZE, opacity }} />;
}
