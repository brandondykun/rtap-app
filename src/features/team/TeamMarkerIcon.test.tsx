import { screen } from '@testing-library/react-native';

import { MAP_IMAGES, MAP_IMAGE_IDS } from '@/features/map/images/map-images';
import { renderWithProviders } from '@/test-utils/render';

import { TeamMarkerIcon } from './TeamMarkerIcon';

const cases = [
  ['live', MAP_IMAGES[MAP_IMAGE_IDS.teammate], 1],
  ['stale-live', MAP_IMAGES[MAP_IMAGE_IDS.teammate], 0.5],
  ['background', MAP_IMAGES[MAP_IMAGE_IDS.teammateHollow], 1],
  ['stale-background', MAP_IMAGES[MAP_IMAGE_IDS.teammateHollow], 0.5],
  ['you', MAP_IMAGES[MAP_IMAGE_IDS.selfNoHeading], 1],
] as const;

describe('TeamMarkerIcon', () => {
  it.each(cases)(
    '%s shows the map image at its opacity',
    async (state, source, opacity) => {
      await renderWithProviders(<TeamMarkerIcon state={state} />);
      const icon = screen.getByTestId(`team-marker-${state}`);
      expect(icon.props.source).toBe(source);
      expect(icon.props.style).toMatchObject({
        width: 24,
        height: 24,
        opacity,
      });
    },
  );

  it('none is an outline circle with no image', async () => {
    await renderWithProviders(<TeamMarkerIcon state='none' />);
    const icon = screen.getByTestId('team-marker-none');
    expect(icon.props.source).toBeUndefined();
  });
});
