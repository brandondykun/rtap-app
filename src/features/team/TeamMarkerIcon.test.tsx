import { screen } from '@testing-library/react-native';

import { SELF_DISC, SELF_ICON_SIZE, TEAMMATE_ICON_SCALE, TEAMMATE_ICON_SIZE } from '@/features/map/images/map-image-specs';
import { MAP_IMAGES, MAP_IMAGE_IDS } from '@/features/map/images/map-images';
import { renderWithProviders } from '@/test-utils/render';

import { MARKER_DISC, markerImageSize, SELF_ARROW, TeamMarkerIcon } from './TeamMarkerIcon';

// The disc (ring included) across the canvas, as scripts/build-map-images.ts draws it.
const TEAMMATE = (MARKER_DISC * TEAMMATE_ICON_SIZE) / (2 * TEAMMATE_ICON_SCALE * (SELF_DISC.radius + SELF_DISC.ring / 2));
const SELF = (MARKER_DISC * SELF_ICON_SIZE) / (2 * (SELF_DISC.radius + SELF_DISC.ring / 2));

const cases = [
  ['live', MAP_IMAGES[MAP_IMAGE_IDS.teammate], 1, TEAMMATE],
  ['stale-live', MAP_IMAGES[MAP_IMAGE_IDS.teammate], 0.5, TEAMMATE],
  ['background', MAP_IMAGES[MAP_IMAGE_IDS.teammateHollow], 1, TEAMMATE],
  ['stale-background', MAP_IMAGES[MAP_IMAGE_IDS.teammateHollow], 0.5, TEAMMATE],
  // Your own: the map's disc and arrow (navigation icon), not the no-heading dot.
  ['you', SELF_ARROW, 1, SELF],
] as const;

describe('TeamMarkerIcon', () => {
  it.each(cases)(
    '%s shows the map image at its opacity, sized so its disc fills the frame',
    async (state, source, opacity, size) => {
      await renderWithProviders(<TeamMarkerIcon state={state} />);
      const icon = screen.getByTestId(`team-marker-${state}`);
      expect(icon.props.source).toBe(source);
      expect(icon.props.style).toMatchObject({
        width: size,
        height: size,
        opacity,
      });
    },
  );

  it('none is an outline circle with no image', async () => {
    await renderWithProviders(<TeamMarkerIcon state='none' />);
    const icon = screen.getByTestId('team-marker-none');
    expect(icon.props.source).toBeUndefined();
    expect(icon.props.style).toMatchObject({ width: MARKER_DISC, height: MARKER_DISC });
  });

  it('draws every disc the same size: about 2.7 times the image is margin kept for the map cone', () => {
    expect(markerImageSize(52, 8.8, 1.6)).toBeCloseTo(51.46, 1);
    expect(TEAMMATE).toBeGreaterThan(MARKER_DISC * 2.5);
    expect(SELF).toBeGreaterThan(MARKER_DISC * 2.5);
  });
});
