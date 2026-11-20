import { screen } from '@testing-library/react-native';

import { renderWithProviders } from '@/test-utils/render';

import { StrengthMeter } from './StrengthMeter';

const mockDims = { width: 390, height: 844, scale: 3, fontScale: 1 };
jest.mock('react-native/Libraries/Utilities/useWindowDimensions', () => ({ __esModule: true, default: () => mockDims }));

beforeEach(() => Object.assign(mockDims, { width: 390, height: 844 }));

const segments = () => [0, 1, 2, 3].map((i) => screen.getByTestId(`strength-segment-${i}`).props.className as string);

describe('StrengthMeter', () => {
  it('fills a segment per level in amber, with its label', async () => {
    await renderWithProviders(<StrengthMeter strength={{ level: 3, label: 'Good', allowed: true }} />);
    expect(segments().map((c) => c.includes('bg-accent'))).toEqual([true, true, true, false]);
    expect(screen.getByText('Good').props.className).toContain('text-accent');
  });

  it('reads in red when the password is not allowed, with the reason', async () => {
    await renderWithProviders(<StrengthMeter strength={{ level: 0, label: 'Too short', allowed: false, reason: 'At least 8 characters.' }} />);
    expect(segments().some((c) => c.includes('bg-accent'))).toBe(false);
    expect(screen.getByText('Too short').props.className).toContain('text-danger');
    expect(screen.getByText('At least 8 characters.')).toBeTruthy();
  });

  it('spans the width under the field in portrait, and sits compact inside it in landscape', async () => {
    await renderWithProviders(<StrengthMeter strength={{ level: 4, label: 'Strong', allowed: true }} />);
    expect(screen.getByTestId('strength-meter').props.className).toContain('w-full');
    await screen.unmount();
    Object.assign(mockDims, { width: 844, height: 390 });
    await renderWithProviders(<StrengthMeter strength={{ level: 4, label: 'Strong', allowed: true }} />);
    expect(screen.getByTestId('strength-meter').props.className).not.toContain('w-full');
  });
});
