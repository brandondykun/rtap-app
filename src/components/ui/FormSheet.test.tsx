import { screen } from '@testing-library/react-native';
import { Platform, Text } from 'react-native';

import { renderWithProviders } from '@/test-utils/render';

import { FormSheet } from './FormSheet';

const mockDims = { width: 390, height: 844, scale: 3, fontScale: 1 };
jest.mock('react-native/Libraries/Utilities/useWindowDimensions', () => ({ __esModule: true, default: () => mockDims }));

async function sheet() {
  await renderWithProviders(
    <FormSheet testID="sheet" title="Name and rank" onClose={jest.fn()} closeButton>
      <Text>Fields</Text>
    </FormSheet>,
  );
  return screen.getByTestId('sheet').props.className as string;
}

const landscape = () => Object.assign(mockDims, { width: 844, height: 390 });
const portrait = () => Object.assign(mockDims, { width: 390, height: 844 });

describe('FormSheet top padding', () => {
  afterEach(portrait);

  it('keeps the full top padding in portrait on Android', async () => {
    const platform = jest.replaceProperty(Platform, 'OS', 'android');
    expect(await sheet()).toContain('pt-10');
    platform.restore();
  });

  // Android landscape: the keyboard takes most of the screen, so the fields sit higher to clear it.
  it('uses less top padding in landscape on Android', async () => {
    const platform = jest.replaceProperty(Platform, 'OS', 'android');
    landscape();
    const className = await sheet();
    expect(className).toContain('pt-6');
    expect(className).not.toContain('pt-10');
    platform.restore();
  });

  it('keeps the full top padding in landscape on iOS', async () => {
    const platform = jest.replaceProperty(Platform, 'OS', 'ios');
    landscape();
    expect(await sheet()).toContain('pt-10');
    platform.restore();
  });
});
