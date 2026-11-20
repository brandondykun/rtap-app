import { screen } from '@testing-library/react-native';

import { renderWithProviders } from '@/test-utils/render';

import { FormError } from './FormError';

describe('FormError', () => {
  it('shows the message in red, announced as an alert', async () => {
    await renderWithProviders(<FormError message="No connection. Try again when you have signal." />);
    const text = screen.getByText('No connection. Try again when you have signal.');
    expect(text.props.className).toContain('text-danger');
    expect(screen.getByRole('alert')).toBeTruthy();
  });

  it('shows nothing without a message', async () => {
    await renderWithProviders(<FormError message={null} />);
    expect(screen.queryByRole('alert')).toBeNull();
  });
});
