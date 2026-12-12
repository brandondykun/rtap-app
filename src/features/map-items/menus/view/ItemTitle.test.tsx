import { screen } from '@testing-library/react-native';

import { composeSidc } from '@/features/symbology/presets';
import { renderWithProviders } from '@/test-utils/render';

import { ItemTitle } from './ItemTitle';

describe('ItemTitle', () => {
  it("puts a unit's type on its own line under the affiliation and set, wrapping rather than cut off", async () => {
    await renderWithProviders(<ItemTitle category="unit" item={{ name: 'HOS-1', sidc: composeSidc('hostile', 'dismounted-sof') }} hidden={false} />);
    expect(screen.getByTestId('item-subtitle', { includeHiddenElements: true })).toHaveTextContent('Hostile · Dismounted');
    const detail = screen.getByTestId('item-subtitle-detail', { includeHiddenElements: true });
    expect(detail).toHaveTextContent('Special operations forces');
    expect(detail.props.numberOfLines).toBeUndefined();
    // Read out as one line, as before.
    expect(screen.getByTestId('item-title')).toHaveAccessibleName('HOS-1, Hostile · Dismounted · Special operations forces');
  });

  it("keeps a land unit's echelon with its type", async () => {
    await renderWithProviders(<ItemTitle category="unit" item={{ name: 'HOS-1', sidc: composeSidc('hostile', 'armor', 'platoon') }} hidden={false} />);
    expect(screen.getByTestId('item-subtitle', { includeHiddenElements: true })).toHaveTextContent('Hostile · Land');
    expect(screen.getByTestId('item-subtitle-detail', { includeHiddenElements: true })).toHaveTextContent('Armor · Platoon');
  });

  it('gives a point one subtitle line', async () => {
    await renderWithProviders(<ItemTitle category="point" item={{ name: 'CP-1', sidc: 'GFGPGPPK------X' }} hidden={false} />);
    expect(screen.getByTestId('item-subtitle', { includeHiddenElements: true })).toHaveTextContent('Checkpoint');
    expect(screen.queryByTestId('item-subtitle-detail', { includeHiddenElements: true })).toBeNull();
  });
});
