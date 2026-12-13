import { screen, waitFor } from '@testing-library/react-native';

import { getSymbolImage } from '@/features/symbology/render/get-symbol-image';
import { renderWithProviders } from '@/test-utils/render';

import { RoleSymbolImage } from './RoleSymbolImage';

const MEDIC = '10032700001101020000';
const MEDIC_LEADER = '10032700711101020000';

beforeEach(() => jest.mocked(getSymbolImage).mockImplementation(async (sidc) => ({ uri: `file:///s/${sidc}.png`, scale: 3 })));
afterEach(() => jest.mocked(getSymbolImage).mockImplementation(async () => null));

describe('RoleSymbolImage', () => {
  it('fits a plain role symbol to the box', async () => {
    await renderWithProviders(<RoleSymbolImage sidc={MEDIC} width={30} height={24} />);
    await waitFor(() => expect(screen.getByTestId(`symbol-${MEDIC}`).props.style).toMatchObject({ width: 30, height: 24 }));
  });

  it('keeps the frame the same size with the leader mark: the mark adds height above the box instead of shrinking it', async () => {
    await renderWithProviders(<RoleSymbolImage sidc={MEDIC_LEADER} width={30} height={24} />);
    await waitFor(() => expect(screen.getByTestId(`symbol-${MEDIC_LEADER}`)).toBeTruthy());
    const { width, height } = screen.getByTestId(`symbol-${MEDIC_LEADER}`).props.style;
    expect(width).toBe(30);
    expect(height).toBeGreaterThan(24 * 1.1);
    expect(screen.getByTestId('role-symbol-box').props.style).toMatchObject({ width: 30, height: 24 });
  });
});
