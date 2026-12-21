import { act, fireEvent, screen } from '@testing-library/react-native';
import { StyleSheet } from 'react-native';
import { State } from 'react-native-gesture-handler';
import { fireGestureHandler, getByGestureTestId } from 'react-native-gesture-handler/jest-utils';

import { EDGE } from '@/features/map/layout';
import { useToast } from '@/stores/toast';
import { renderWithProviders } from '@/test-utils/render';
import { themeColors } from '@/theme/tokens';

import { ARRIVAL_SETTLE_MS, Toast, TOAST_EXIT_MS, TOAST_MAX_WIDTH, TOAST_MIN_WIDTH, TOAST_SWIPE_DISTANCE, TOAST_SWIPE_VELOCITY } from './Toast';

const LONG = 60_000;

beforeEach(() => useToast.setState({ toast: null }));
afterEach(() => jest.useRealTimers());

describe('Toast', () => {
  describe('Average mode\'s hold-still notice', () => {
    const show = () => act(async () => useToast.getState().show('Accuracy improves over a few minutes', 'average', { sticky: true, title: 'HOLD STILL' }));

    it('is a glass card edged in Average mode\'s orange, its title orange over the message, across the screen in portrait', async () => {
      await renderWithProviders(<Toast top={100} landscape={false} />);
      await show();
      const card = screen.getByTestId('toast-average');
      expect(card.props.className).toMatch(/\brounded-2xl\b.*\bbg-surface-glass\b/);
      expect(card).toHaveStyle({ borderLeftColor: themeColors('dark').averaged, marginLeft: EDGE, marginRight: EDGE });
      expect(card.props.className).toContain('self-stretch');
      expect(screen.getByText('HOLD STILL')).toHaveStyle({ color: themeColors('dark').averaged });
      expect(screen.getByText('Accuracy improves over a few minutes')).toBeTruthy();
      // Phone-vibrating icon, then a hairline before ✕.
      expect(screen.getByTestId('toast-average-divider')).toBeTruthy();
      await fireEvent.press(screen.getByRole('button', { name: 'Dismiss' }));
      expect(useToast.getState().toast).toBeNull();
    });

    it('reads on one line in landscape, the message after a dot, and only as wide as that line', async () => {
      await renderWithProviders(<Toast top={100} landscape />);
      await show();
      expect(screen.getByTestId('toast-average')).toHaveTextContent(/HOLD STILL · accuracy improves over a few minutes/);
      expect(screen.queryByText('Accuracy improves over a few minutes')).toBeNull();
      expect(screen.getByTestId('toast-average').props.className).not.toContain('self-stretch');
    });

    it('stays until dismissed', async () => {
      jest.useFakeTimers();
      await renderWithProviders(<Toast top={100} landscape={false} />);
      await show();
      await act(async () => jest.advanceTimersByTime(LONG));
      expect(screen.getByTestId('toast-average')).toBeTruthy();
    });
  });

  it('renders nothing without a toast', async () => {
    await renderWithProviders(<Toast top={100} landscape={false} />);
    expect(screen.queryByRole('alert')).toBeNull();
  });

  const card = () => screen.getByRole('alert');
  const swipe = (translationY: number, velocityY = 0) =>
    act(() => {
      fireGestureHandler(getByGestureTestId('toast-swipe'), [
        { state: State.BEGAN, translationY: 0, velocityY: 0 },
        { state: State.ACTIVE, translationY, velocityY },
        { state: State.END, translationY, velocityY },
      ]);
    });

  it('counts down for its own duration, then slides out', async () => {
    jest.useFakeTimers();
    await renderWithProviders(<Toast top={100} landscape={false} />);
    await act(async () => useToast.getState().show('Could not add the point.'));
    const { durationMs } = useToast.getState().toast!;
    expect(screen.getByTestId('toast-countdown')).toBeTruthy();
    await act(async () => jest.advanceTimersByTime(durationMs - 1));
    expect(useToast.getState().toast).not.toBeNull();
    // Time is up: it slides out, and is gone once it has.
    await act(async () => jest.advanceTimersByTime(1 + TOAST_EXIT_MS - 1));
    expect(useToast.getState().toast).not.toBeNull();
    await act(async () => jest.advanceTimersByTime(1));
    expect(useToast.getState().toast).toBeNull();
  });

  // Raised while another screen was on top (Sign in), it turns up as this screen slides back in: the slide doesn't count.
  it('gives a toast raised before it appeared extra time while its screen settles', async () => {
    jest.useFakeTimers();
    useToast.getState().show('Callsign set to VIPER 1 from your account', 'info');
    const { durationMs } = useToast.getState().toast!;
    await renderWithProviders(<Toast top={100} landscape={false} />);
    await act(async () => jest.advanceTimersByTime(durationMs + ARRIVAL_SETTLE_MS + TOAST_EXIT_MS - 1));
    expect(useToast.getState().toast).not.toBeNull();
    await act(async () => jest.advanceTimersByTime(1));
    expect(useToast.getState().toast).toBeNull();
  });

  it('closes when swiped up, far enough or fast enough', async () => {
    jest.useFakeTimers();
    await renderWithProviders(<Toast top={100} landscape={false} />);
    await act(async () => useToast.getState().show('Swipe me', 'info'));
    await swipe(-(TOAST_SWIPE_DISTANCE + 1));
    await act(async () => jest.advanceTimersByTime(TOAST_EXIT_MS));
    expect(useToast.getState().toast).toBeNull();

    await act(async () => useToast.getState().show('Flick me', 'info'));
    await swipe(-5, -(TOAST_SWIPE_VELOCITY + 1));
    await act(async () => jest.advanceTimersByTime(TOAST_EXIT_MS));
    expect(useToast.getState().toast).toBeNull();
  });

  it('stays when the swipe is short, or downward', async () => {
    jest.useFakeTimers();
    await renderWithProviders(<Toast top={100} landscape={false} />);
    await act(async () => useToast.getState().show('Stay put', 'info'));
    await swipe(-(TOAST_SWIPE_DISTANCE - 5));
    await swipe(80, 2000);
    await act(async () => jest.advanceTimersByTime(TOAST_EXIT_MS));
    expect(useToast.getState().toast?.message).toBe('Stay put');
  });

  // Holding is the countdown's (countdown.test.ts); here, a touch that lets go carries on where it was, not from the start.
  it('carries on with its countdown after a touch, rather than starting over', async () => {
    jest.useFakeTimers();
    await renderWithProviders(<Toast top={100} landscape={false} />);
    await act(async () => useToast.getState().show('Touch me', 'info'));
    const { durationMs } = useToast.getState().toast!;
    await act(async () => jest.advanceTimersByTime(1000));
    await act(() => {
      fireGestureHandler(getByGestureTestId('toast-swipe'), [{ state: State.BEGAN, translationY: 0 }, { state: State.END, translationY: 0 }]);
    });
    await act(async () => jest.advanceTimersByTime(durationMs - 1000 + TOAST_EXIT_MS - 1));
    expect(useToast.getState().toast).not.toBeNull();
    await act(async () => jest.advanceTimersByTime(1));
    expect(useToast.getState().toast).toBeNull();
  });

  it('does not close on a tap (swipe it up instead); screen readers get a Dismiss action', async () => {
    jest.useFakeTimers();
    await renderWithProviders(<Toast top={100} landscape={false} />);
    await act(async () => useToast.getState().show('Tap me', 'info'));
    await fireEvent.press(screen.getByText('Tap me'));
    expect(useToast.getState().toast).not.toBeNull();
    expect(card().props.accessibilityActions).toEqual(expect.arrayContaining([expect.objectContaining({ name: 'escape' })]));
    await fireEvent(card(), 'accessibilityAction', { nativeEvent: { actionName: 'escape' } });
    await act(async () => jest.advanceTimersByTime(TOAST_EXIT_MS));
    expect(useToast.getState().toast).toBeNull();
  });

  it('is sky blue with an icon tile for info, dark red edged in red for an error', async () => {
    await renderWithProviders(<Toast top={100} landscape={false} />);
    await act(async () => useToast.getState().show('Saved.', 'info'));
    let cls = card().props.className as string;
    expect(cls).toContain('bg-toast-info');
    expect(cls).toContain('border-toast-info-border');
    expect(screen.getByTestId('toast-icon-tile').props.className).toContain('bg-toast-info-tile');
    expect(screen.getByText('Saved.').props.className).toContain('text-toast-info-text');
    await act(async () => useToast.getState().show('Could not save.', 'error'));
    cls = card().props.className as string;
    expect(cls).toContain('bg-danger-subtle');
    expect(cls).toContain('border-danger');
    expect(screen.getByTestId('toast-icon-tile').props.className).toContain('bg-toast-error-tile');
    expect(screen.getByText('Could not save.').props.className).toContain('text-on-danger-subtle');
  });

  it('is as wide as the screen in portrait', async () => {
    await renderWithProviders(<Toast top={100} landscape={false} />);
    await act(async () => useToast.getState().show('Saved.', 'info'));
    expect(StyleSheet.flatten(card().props.style)).toMatchObject({ width: '100%', maxWidth: TOAST_MAX_WIDTH });
  });

  it('in landscape fits its text, between TOAST_MIN_WIDTH and TOAST_MAX_WIDTH (then wraps)', async () => {
    await renderWithProviders(<Toast top={100} landscape />);
    await act(async () => useToast.getState().show('Saved.', 'info'));
    const style = StyleSheet.flatten(card().props.style);
    expect(style).toMatchObject({ minWidth: TOAST_MIN_WIDTH, maxWidth: TOAST_MAX_WIDTH });
    expect(style.width).toBeUndefined();
  });

  it('names the card with its message and second line, as a screen reader reads it (and iOS shows UI tests only that name)', async () => {
    await renderWithProviders(<Toast top={100} landscape={false} />);
    await act(async () => useToast.getState().show('Name taken.', 'error', { detail: 'Choose a different name.' }));
    expect(card().props.accessibilityLabel).toBe('Name taken. Choose a different name.');
    await act(async () => useToast.getState().show('Callsign set to VIPER 1 from your account', 'info', { emphasis: 'VIPER 1' }));
    expect(card().props.accessibilityLabel).toBe('Callsign set to VIPER 1 from your account');
  });

  it('shows a quieter second line under the message when there is one', async () => {
    await renderWithProviders(<Toast top={100} landscape={false} />);
    await act(async () => useToast.getState().show('Name taken.', 'error', { detail: 'Choose a different name.' }));
    expect(screen.getByText('Name taken.')).toBeTruthy();
    expect(screen.getByText('Choose a different name.').props.className).toContain('text-toast-error-detail');
    await act(async () => useToast.getState().show('Saved.', 'info'));
    expect(screen.queryByText('Choose a different name.')).toBeNull();
  });

  it('sets the emphasised part of the message (a callsign) in bold mono', async () => {
    await renderWithProviders(<Toast top={100} landscape={false} />);
    await act(async () => useToast.getState().show('Callsign set to VIPER 1 from your account', 'info', { emphasis: 'VIPER 1' }));
    expect(screen.getByText('VIPER 1').props.className).toContain('font-mono-bold');
    expect(screen.getByText(/^Callsign set to/)).toHaveTextContent('Callsign set to VIPER 1 from your account');
  });

  it('keeps a sticky toast until its close button is pressed; tapping the message does nothing', async () => {
    jest.useFakeTimers();
    await renderWithProviders(<Toast top={0} landscape={false} />);
    await act(async () => useToast.getState().show('Stay', 'info', { sticky: true }));
    await act(async () => jest.advanceTimersByTime(LONG));
    await fireEvent.press(screen.getByText('Stay'));
    expect(screen.getByText('Stay')).toBeTruthy();
    expect(screen.queryByTestId('toast-countdown')).toBeNull();
    await fireEvent.press(screen.getByLabelText('Dismiss'));
    await act(async () => jest.advanceTimersByTime(TOAST_EXIT_MS));
    expect(screen.queryByText('Stay')).toBeNull();
  });

  // A toast belongs to the screen that showed it: leaving that screen (its Toast unmounts) drops it, so it never turns up
  // later on another screen.
  it('drops the toast it was showing when it unmounts', async () => {
    const view = await renderWithProviders(<Toast top={0} landscape={false} />);
    await act(async () => useToast.getState().show('Point deleted.', 'info', { sticky: true }));
    await view.unmount();
    expect(useToast.getState().toast).toBeNull();
  });

  it("leaves a toast it never showed when it unmounts", async () => {
    const view = await renderWithProviders(<Toast top={0} landscape={false} />);
    await act(async () => useToast.getState().show('Shown here.', 'info'));
    await act(async () => useToast.getState().hide());
    await view.unmount();
    useToast.getState().show('Raised after.', 'info');
    expect(useToast.getState().toast?.message).toBe('Raised after.');
  });
});
