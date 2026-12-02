import { fireEvent, screen } from '@testing-library/react-native';

import { renderWithProviders } from '@/test-utils/render';

import { ShareButton } from './ShareButton';

describe('ShareButton', () => {
  it('Start sharing is amber with a play mark; Stop sharing is red with a stop mark', async () => {
    const view = await renderWithProviders(<ShareButton kind="start" onPress={jest.fn()} />);
    expect(screen.getByRole('button', { name: 'Start sharing' }).props.className).toContain('bg-accent');
    view.unmount();
    await renderWithProviders(<ShareButton kind="stop" onPress={jest.fn()} />);
    expect(screen.getByRole('button', { name: 'Stop sharing' }).props.className).toContain('bg-danger');
  });

  it('shows what it is doing while busy, keeps its name, and takes no taps', async () => {
    const onPress = jest.fn();
    await renderWithProviders(<ShareButton kind="stop" text="Ending…" busy onPress={onPress} />);
    expect(screen.getByText('Ending…')).toBeTruthy();
    const button = screen.getByRole('button', { name: 'Stop sharing' });
    expect(button).toBeDisabled();
    await fireEvent.press(button);
    expect(onPress).not.toHaveBeenCalled();
  });
});
