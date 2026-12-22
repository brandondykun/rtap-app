import { fireEvent, screen } from '@testing-library/react-native';
import { Keyboard, Platform, StyleSheet, Text } from 'react-native';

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

describe('FormSheet close button on Android', () => {
  afterEach(portrait);

  // The swipe strip lies over the title row; it must stop short of the ✕ or it takes the ✕'s taps.
  it.each([
    ['portrait', portrait],
    ['landscape', landscape],
  ])('keeps the swipe strip off the ✕ in %s', async (_, orient) => {
    const platform = jest.replaceProperty(Platform, 'OS', 'android');
    orient();
    await sheet();
    const strip = screen.getByTestId('sheet-dismiss-strip');
    // 16 pt side padding + the 44 pt ✕ (no safe-area inset in tests).
    expect(StyleSheet.flatten(strip.props.style).right).toBe(60);
    platform.restore();
  });
});

describe('FormSheet scroll', () => {
  afterEach(portrait);

  async function scrolling() {
    await renderWithProviders(
      <FormSheet testID="sheet" title="Op Iron" onClose={jest.fn()} closeButton scroll>
        <Text>Rows</Text>
      </FormSheet>,
    );
    return screen.getByTestId('sheet-scroll');
  }

  it('lets tall rows scroll under the title, held to the room the screen leaves (landscape: little)', async () => {
    landscape();
    const scroll = await scrolling();
    // 390 high, less the top padding, the title row and the gap (no insets in tests): it runs to the bottom edge, with
    // the bottom padding inside it, after the last row.
    expect(StyleSheet.flatten(scroll.parent?.props.style).maxHeight).toBe(390 - 40 - 44 - 16);
    expect(StyleSheet.flatten(scroll.props.contentContainerStyle).paddingBottom).toBe(32);
    expect(StyleSheet.flatten(screen.getByTestId('sheet').props.style).paddingBottom).toBe(0);
    expect(screen.getByText('Rows')).toBeTruthy();
    expect(screen.getByRole('header', { name: 'Op Iron' })).toBeTruthy();
  });

  it('has more room in portrait', async () => {
    const scroll = await scrolling();
    expect(StyleSheet.flatten(scroll.parent?.props.style).maxHeight).toBe(844 - 40 - 44 - 16);
  });

  it('a sheet without scroll has no scroll view, and keeps its bottom padding', async () => {
    await sheet();
    expect(screen.queryByTestId('sheet-scroll')).toBeNull();
    expect(StyleSheet.flatten(screen.getByTestId('sheet').props.style).paddingBottom).toBe(32);
  });
});

describe('FormSheet keyboard', () => {
  it('a tap on the sheet (not on a field or button) closes the keyboard', async () => {
    const dismiss = jest.spyOn(Keyboard, 'dismiss').mockImplementation(() => {});
    await sheet();
    const target = screen.getByTestId('sheet');
    expect(target.props.onStartShouldSetResponder?.()).toBe(true);
    await fireEvent(target, 'responderRelease');
    expect(dismiss).toHaveBeenCalledTimes(1);
    dismiss.mockRestore();
  });

  it('marks its title, so a UI test can tap it to close the keyboard (a known spot on any sheet)', async () => {
    await sheet();
    expect(screen.getByTestId('form-sheet-title').props.children).toBe('Name and rank');
  });
});
