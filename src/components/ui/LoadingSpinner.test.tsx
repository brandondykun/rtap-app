import { act, screen } from '@testing-library/react-native';

import { renderWithProviders } from '@/test-utils/render';

import { LoadingSpinner, SPINNER_DELAY_MS } from './LoadingSpinner';

describe('LoadingSpinner', () => {
  afterEach(() => jest.useRealTimers());

  it('shows nothing for the first moment (a fast load never flashes it), then the spinner', async () => {
    jest.useFakeTimers();
    await renderWithProviders(<LoadingSpinner label="Loading missions" />);
    expect(screen.queryByLabelText('Loading missions')).toBeNull();
    await act(async () => {
      jest.advanceTimersByTime(SPINNER_DELAY_MS);
    });
    expect(screen.getByLabelText('Loading missions')).toBeTruthy();
  });
});
