import { screen } from '@testing-library/react-native';

import { renderWithProviders } from '@/test-utils/render';

import { TextField } from './TextField';

describe('TextField', () => {
  // A text class with a line height (text-base is 16/24) pushes typed text below the placeholder on iOS.
  it('a large field sets its text size without a line height, so typed text sits where the placeholder did', async () => {
    await renderWithProviders(<TextField large accessibilityLabel="Email" placeholder="you@example.com" value="" onChangeText={() => {}} />);
    const className = screen.getByLabelText('Email').props.className as string;
    expect(className).not.toContain('text-base');
    expect(className).toContain('text-[16px]');
  });
});
