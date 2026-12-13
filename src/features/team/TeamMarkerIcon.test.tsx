import { screen } from '@testing-library/react-native';

import { SELF_DISC, SELF_ICON_SIZE } from '@/features/map/images/map-image-specs';
import { getSymbolImage } from '@/features/symbology/render/get-symbol-image';
import { renderWithProviders } from '@/test-utils/render';

import { MARKER_DISC, markerImageSize, SELF_ARROW, TeamMarkerIcon } from './TeamMarkerIcon';

// The disc (ring included) across the canvas, as scripts/build-map-images.ts draws it.
const SELF = (MARKER_DISC * SELF_ICON_SIZE) / (2 * (SELF_DISC.radius + SELF_DISC.ring / 2));

const cases = [
  // Your own: the map's disc and arrow (navigation icon), not the no-heading dot.
  ['you', SELF_ARROW, 1, SELF],
] as const;

const MEDIC = '10032700711101020000';

// Symbols draw for real here (the setup's default draws none).
beforeEach(() => jest.mocked(getSymbolImage).mockImplementation(async (sidc) => ({ uri: `file:///s/${sidc}.png`, scale: 3 })));
afterEach(() => jest.mocked(getSymbolImage).mockImplementation(async () => null));

describe('TeamMarkerIcon', () => {
  it.each([
    ['live', 1],
    ['background', 1],
    ['stale-live', 0.5],
    ['stale-background', 0.5],
    ['none', 0.5],
  ] as const)("a teammate (%s) shows their role symbol, at opacity %s", async (state, opacity) => {
    await renderWithProviders(<TeamMarkerIcon state={state} sidc={MEDIC} />);
    const marker = screen.getByTestId(`team-marker-${state}`);
    expect(marker.props.style).toMatchObject({ opacity });
    expect(await screen.findByTestId(`symbol-${MEDIC}`)).toBeTruthy();
  });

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


  it('draws your disc the same size: about 2.7 times the image is margin kept for the map cone', () => {
    expect(markerImageSize(52, 8.8, 1.6)).toBeCloseTo(51.46, 1);
    expect(SELF).toBeGreaterThan(MARKER_DISC * 2.5);
  });
});
