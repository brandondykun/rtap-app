import { fireEvent, screen } from '@testing-library/react-native';

import { renderWithProviders } from '@/test-utils/render';

import { ShareButton } from './ShareButton';

describe('ShareButton', () => {
  it('Start sharing is amber, with a play mark', async () => {
    await renderWithProviders(<ShareButton kind="start" onPress={jest.fn()} />);
    expect(screen.getByRole('button', { name: 'Start sharing' }).props.className).toContain('bg-accent');
  });

  it('Stop sharing is red, with a stop mark', async () => {
    const onPress = jest.fn();
    await renderWithProviders(<ShareButton kind="stop" onPress={onPress} />);
    const button = screen.getByRole('button', { name: 'Stop sharing' });
    expect(button.props.className).toContain('bg-danger-strong');
    await fireEvent.press(button);
    expect(onPress).toHaveBeenCalledTimes(1);
  });

  it('shows what it is doing while busy, keeps its name, and takes no taps', async () => {
    const onPress = jest.fn();
    await renderWithProviders(<ShareButton kind="stop" text="Ending…" busy onPress={onPress} />);
    const button = screen.getByTestId('share-button-stop');
    // After the stop mark.
    expect(button).toHaveTextContent(/Ending…$/);
    expect(button.props.accessibilityLabel).toBe('Stop sharing');
    expect(button).toBeDisabled();
    await fireEvent.press(button);
    expect(onPress).not.toHaveBeenCalled();
  });
});
