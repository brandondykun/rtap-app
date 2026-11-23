import { act, fireEvent, screen, within } from '@testing-library/react-native';

import { renderWithProviders } from '@/test-utils/render';

import { DEV_BUTTON_HIDE_MS, DevMenu } from './DevMenu';

let mockDims = { width: 390, height: 844, scale: 3, fontScale: 1 };
jest.mock('react-native/Libraries/Utilities/useWindowDimensions', () => ({ __esModule: true, default: () => mockDims }));
beforeEach(() => {
  mockDims = { width: 390, height: 844, scale: 3, fontScale: 1 };
});

describe('DevMenu', () => {
  it('is one small button until opened, then lists its actions', async () => {
    const run = jest.fn();
    await renderWithProviders(<DevMenu actions={[{ label: 'Seed 5k', icon: 'database-plus-outline', onPress: run }]} />);
    expect(screen.queryByRole('button', { name: 'Seed 5k' })).toBeNull();
    await fireEvent.press(screen.getByRole('button', { name: 'Developer menu' }));
    expect(screen.getByRole('header', { name: 'Developer' })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Seed 5k' })).toBeTruthy();
  });

  it('closes, then runs the chosen action', async () => {
    const run = jest.fn();
    await renderWithProviders(<DevMenu actions={[{ label: 'Landing', icon: 'rocket-launch-outline', onPress: run }]} />);
    await fireEvent.press(screen.getByRole('button', { name: 'Developer menu' }));
    await fireEvent.press(screen.getByRole('button', { name: 'Landing' }));
    expect(run).toHaveBeenCalledTimes(1);
    expect(screen.queryByTestId('dev-menu')).toBeNull();
  });

  it('an action that asks first asks inside the same card (no second dialog), and runs only when confirmed', async () => {
    // iOS can't show a second modal while this one is still closing, so the question replaces the list in this card.
    const run = jest.fn();
    const confirm = { title: 'Empty?', message: 'Deletes the missions.', confirmLabel: 'Empty' };
    await renderWithProviders(<DevMenu actions={[{ label: 'Empty', icon: 'delete-sweep-outline', onPress: run, confirm }]} />);
    await fireEvent.press(screen.getByRole('button', { name: 'Developer menu' }));
    await fireEvent.press(screen.getByRole('button', { name: 'Empty' }));
    const card = screen.getByTestId('dev-menu');
    expect(within(card).getByRole('header', { name: 'Empty?' })).toBeTruthy();
    expect(within(card).getByText('Deletes the missions.')).toBeTruthy();
    expect(run).not.toHaveBeenCalled();
    await fireEvent.press(within(card).getByRole('button', { name: 'Empty' }));
    expect(run).toHaveBeenCalledTimes(1);
    expect(screen.queryByTestId('dev-menu')).toBeNull();
  });

  it('Cancel on the question runs nothing and closes', async () => {
    const run = jest.fn();
    const confirm = { title: 'Empty?', message: 'Deletes the missions.', confirmLabel: 'Empty' };
    await renderWithProviders(<DevMenu actions={[{ label: 'Empty', icon: 'delete-sweep-outline', onPress: run, confirm }]} />);
    await fireEvent.press(screen.getByRole('button', { name: 'Developer menu' }));
    await fireEvent.press(screen.getByRole('button', { name: 'Empty' }));
    await fireEvent.press(screen.getByRole('button', { name: 'Cancel' }));
    expect(run).not.toHaveBeenCalled();
    expect(screen.queryByTestId('dev-menu')).toBeNull();
    // Opening it again shows the list, not the question.
    await fireEvent.press(screen.getByRole('button', { name: 'Developer menu' }));
    expect(screen.queryByRole('header', { name: 'Empty?' })).toBeNull();
  });

  it('never runs off the screen: the card is capped to the screen and the actions scroll', async () => {
    mockDims = { width: 844, height: 390, scale: 3, fontScale: 1 };
    const many = Array.from({ length: 12 }, (_, i) => ({ label: `Action ${i}`, icon: 'database-plus-outline' as const, onPress: jest.fn() }));
    await renderWithProviders(<DevMenu actions={many} />);
    await fireEvent.press(screen.getByRole('button', { name: 'Developer menu' }));
    // 390 high, less 24 pt of room top and bottom (no safe-area insets in tests).
    expect(screen.getByTestId('dev-menu').props.style).toEqual(expect.objectContaining({ maxHeight: 390 - 48 }));
    const list = screen.getByTestId('dev-menu-actions');
    expect(within(list).getByRole('button', { name: 'Action 11' })).toBeTruthy();
    // The title and Close stay outside the scrolling list.
    expect(within(list).queryByRole('header', { name: 'Developer' })).toBeNull();
    expect(within(list).queryByRole('button', { name: 'Close' })).toBeNull();
  });

  it('closes from Close or a tap outside, running nothing', async () => {
    const run = jest.fn();
    await renderWithProviders(<DevMenu actions={[{ label: 'Landing', icon: 'rocket-launch-outline', onPress: run }]} />);
    await fireEvent.press(screen.getByRole('button', { name: 'Developer menu' }));
    await fireEvent.press(screen.getByRole('button', { name: 'Close' }));
    expect(screen.queryByTestId('dev-menu')).toBeNull();
    await fireEvent.press(screen.getByRole('button', { name: 'Developer menu' }));
    await fireEvent.press(screen.getByLabelText('Close developer menu', { includeHiddenElements: true }));
    expect(screen.queryByTestId('dev-menu')).toBeNull();
    expect(run).not.toHaveBeenCalled();
  });

  it('shown or hidden, the wrench takes the same box, out of the header text alignment', async () => {
    // The MISSIONS row lines its text up on a baseline. The wrench (an icon glyph) and the blank left in its place must
    // both stay out of that, at one fixed size, or hiding it would move the title.
    await renderWithProviders(<DevMenu actions={[]} />);
    const box = (cls: string) => cls.split(/\s+/).filter((c) => /^(h-|w-|self-)/.test(c)).sort();
    const shown = box(screen.getByRole('button', { name: 'Developer menu' }).props.className);
    expect(shown).toContain('self-center');
    await fireEvent.press(screen.getByRole('button', { name: 'Developer menu' }));
    await fireEvent.press(screen.getByRole('button', { name: 'Hide button' }));
    expect(box(screen.getByTestId('dev-menu-hidden').props.className)).toEqual(shown);
  });

  it('Hide button hides the wrench for a while, then brings it back', async () => {
    jest.useFakeTimers();
    try {
      await renderWithProviders(<DevMenu actions={[]} />);
      await fireEvent.press(screen.getByRole('button', { name: 'Developer menu' }));
      await fireEvent.press(screen.getByRole('button', { name: 'Hide button' }));
      expect(screen.queryByRole('button', { name: 'Developer menu' })).toBeNull();
      expect(screen.getByTestId('dev-menu-hidden')).toBeTruthy();
      await act(() => jest.advanceTimersByTime(DEV_BUTTON_HIDE_MS - 1));
      expect(screen.queryByRole('button', { name: 'Developer menu' })).toBeNull();
      await act(() => jest.advanceTimersByTime(1));
      expect(screen.getByRole('button', { name: 'Developer menu' })).toBeTruthy();
    } finally {
      jest.useRealTimers();
    }
  });
});
