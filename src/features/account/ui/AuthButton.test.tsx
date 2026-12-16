import { fireEvent, screen } from '@testing-library/react-native';

import { renderWithProviders } from '@/test-utils/render';

import { AuthButton } from './AuthButton';

describe('AuthButton', () => {
  it('a primary button is amber, presses, and reads its title', async () => {
    const onPress = jest.fn();
    await renderWithProviders(<AuthButton title="Sign in" onPress={onPress} variant="primary" />);
    const button = screen.getByRole('button', { name: 'Sign in' });
    expect(button.props.className).toContain('bg-accent');
    expect(button.props.className).toContain('active:opacity-60');
    expect(screen.getByText('SIGN IN')).toBeTruthy();
    await fireEvent.press(button);
    expect(onPress).toHaveBeenCalledTimes(1);
  });

  it('a danger button is red, its title in capitals, and presses', async () => {
    const onPress = jest.fn();
    await renderWithProviders(<AuthButton title="Delete account" onPress={onPress} variant="danger" icon="trash-can-outline" />);
    const button = screen.getByRole('button', { name: 'Delete account' });
    expect(button.props.className).toContain('bg-danger');
    expect(button.props.className).toContain('active:opacity-60');
    expect(screen.getByText('DELETE ACCOUNT')).toBeTruthy();
    await fireEvent.press(button);
    expect(onPress).toHaveBeenCalledTimes(1);
  });

  it('a disabled button is dimmed and does not press', async () => {
    const onPress = jest.fn();
    await renderWithProviders(<AuthButton title="Verify" onPress={onPress} variant="primary" disabled />);
    const button = screen.getByRole('button', { name: 'Verify' });
    expect(button.props.className).toContain('opacity-40');
    expect(button.props.accessibilityState).toMatchObject({ disabled: true });
    await fireEvent.press(button);
    expect(onPress).not.toHaveBeenCalled();
  });

  it('a busy button shows it is working and does not press again', async () => {
    const onPress = jest.fn();
    await renderWithProviders(<AuthButton title="Sign in" onPress={onPress} variant="primary" busy />);
    const button = screen.getByRole('button', { name: 'Sign in' });
    expect(button.props.accessibilityState).toMatchObject({ busy: true });
    expect(screen.getByTestId('auth-button-busy')).toBeTruthy();
    await fireEvent.press(button);
    expect(onPress).not.toHaveBeenCalled();
  });

  it('a secondary button is outlined', async () => {
    await renderWithProviders(<AuthButton title="Resend code" onPress={() => {}} variant="secondary" icon="refresh" />);
    const button = screen.getByRole('button', { name: 'Resend code' });
    expect(button.props.className).toContain('border-border');
    expect(button.props.className).not.toContain('bg-accent');
    expect(screen.getByText('RESEND CODE')).toBeTruthy();
  });

  it('takes a style, so two buttons can share a row (Terms and Privacy in landscape)', async () => {
    await renderWithProviders(
      <>
        <AuthButton title="Sign out" onPress={() => {}} variant="secondary" style={{ flex: 1 }} />
        <AuthButton title="Agree" onPress={() => {}} variant="primary" style={{ flex: 1.3 }} />
      </>,
    );
    expect(screen.getByRole('button', { name: 'Sign out' })).toHaveStyle({ flex: 1 });
    expect(screen.getByRole('button', { name: 'Agree' })).toHaveStyle({ flex: 1.3 });
  });
});
