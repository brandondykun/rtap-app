import { fireEvent, screen } from '@testing-library/react-native';
import { Text } from 'react-native';

import { renderWithProviders } from '@/test-utils/render';

import { AuthField } from './AuthField';

describe('AuthField', () => {
  it('labels the field in tracked capitals', async () => {
    await renderWithProviders(<AuthField label="Email" value="" onChangeText={() => {}} />);
    expect(screen.getByText('EMAIL', { includeHiddenElements: true }).props.className).toMatch(/\btracking-/);
    expect(screen.getByLabelText('Email')).toBeTruthy();
  });

  it('keeps the capitals label out of screen readers and UI tests: the field itself carries the name', async () => {
    // Read aloud, "EMAIL" then "Email, text field" said it twice; on iOS a tap on "Email" found the label, not the box.
    await renderWithProviders(<AuthField label="Email" value="" onChangeText={() => {}} />);
    const shown = screen.getByText('EMAIL', { includeHiddenElements: true });
    expect(shown.props.accessibilityElementsHidden).toBe(true);
    expect(shown.props.importantForAccessibility).toBe('no-hide-descendants');
  });

  it('hides a secure field until the eye shows it, and hides it again', async () => {
    await renderWithProviders(<AuthField label="Password" value="hunter22" onChangeText={() => {}} secure />);
    expect(screen.getByLabelText('Password').props.secureTextEntry).toBe(true);
    await fireEvent.press(screen.getByRole('button', { name: 'Show password' }));
    expect(screen.getByLabelText('Password').props.secureTextEntry).toBe(false);
    await fireEvent.press(screen.getByRole('button', { name: 'Hide password' }));
    expect(screen.getByLabelText('Password').props.secureTextEntry).toBe(true);
  });

  it('has no eye when not secure', async () => {
    await renderWithProviders(<AuthField label="Email" value="" onChangeText={() => {}} />);
    expect(screen.queryByRole('button', { name: 'Show password' })).toBeNull();
    expect(screen.getByLabelText('Email').props.secureTextEntry).toBeFalsy();
  });

  it('shows its error in red under the field', async () => {
    await renderWithProviders(<AuthField label="Email" value="x" onChangeText={() => {}} error="Enter a valid email." />);
    expect(screen.getByText('Enter a valid email.').props.className).toContain('text-danger');
    expect(screen.getByLabelText('Email').props.className).toContain('border-danger');
  });

  it('puts its label action (Forgot?) at the right of the label', async () => {
    const onPress = jest.fn();
    await renderWithProviders(<AuthField label="Password" value="" onChangeText={() => {}} secure labelAction={{ title: 'Forgot?', onPress }} />);
    await fireEvent.press(screen.getByRole('button', { name: 'Forgot?' }));
    expect(onPress).toHaveBeenCalled();
  });

  it('shows what it is given at the right inside the field', async () => {
    await renderWithProviders(<AuthField label="Confirm password" value="" onChangeText={() => {}} trailing={<Text>Match</Text>} />);
    expect(screen.getByText('Match')).toBeTruthy();
  });

  it('passes the rest to the text input and reports typing', async () => {
    const onChangeText = jest.fn();
    await renderWithProviders(<AuthField label="Email" value="" onChangeText={onChangeText} textContentType="emailAddress" autoComplete="email" />);
    const input = screen.getByLabelText('Email');
    expect(input.props.textContentType).toBe('emailAddress');
    await fireEvent.changeText(input, 'a@b.c');
    expect(onChangeText).toHaveBeenCalledWith('a@b.c');
  });

  it('borders the field in amber while focused, like every other field, with no extra halo', async () => {
    await renderWithProviders(<AuthField label="Email" value="" onChangeText={() => {}} />);
    const input = screen.getByLabelText('Email');
    await fireEvent(input, 'focus');
    expect(screen.getByLabelText('Email').props.className).toContain('border-accent');
    expect(screen.queryByTestId('auth-field-ring')).toBeNull();
    await fireEvent(input, 'blur');
    expect(screen.getByLabelText('Email').props.className).toContain('border-border');
  });
});
