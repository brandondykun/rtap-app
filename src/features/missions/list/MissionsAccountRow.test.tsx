import { fireEvent, screen } from '@testing-library/react-native';

import type { components } from '@/lib/api/schema';
import { DEFAULT_ACCOUNT, useAccount } from '@/stores/account';
import { renderWithProviders } from '@/test-utils/render';

import { MissionsAccountRow } from './MissionsAccountRow';

const mockRouter = { push: jest.fn(), replace: jest.fn(), back: jest.fn() };
jest.mock('expo-router', () => ({ useRouter: () => mockRouter }));

type User = components['schemas']['User'];
const USER: User = {
  id: 'u1',
  email: 'viper1@ridgeline.team',
  email_confirmed: true,
  public_id: 'UQRT-9HKU',
  preferred_callsign: 'VIPER 1',
  date_joined: '2026-11-20T00:00:00Z',
};

const apiUrl = process.env.EXPO_PUBLIC_API_URL;

beforeEach(() => {
  useAccount.setState(DEFAULT_ACCOUNT);
  mockRouter.push.mockClear();
  process.env.EXPO_PUBLIC_API_URL = apiUrl;
});
afterAll(() => {
  process.env.EXPO_PUBLIC_API_URL = apiUrl;
});

describe('MissionsAccountRow', () => {
  it('signed out: "Not signed in" and "Sign in"; pressing opens Sign in from the menu', async () => {
    await renderWithProviders(<MissionsAccountRow />);
    expect(screen.getByText('Not signed in')).toBeTruthy();
    expect(screen.getByText('Sign in')).toBeTruthy();
    const row = screen.getByTestId('missions-account-row');
    expect(row.props.accessibilityRole).toBe('button');
    expect(row.props.accessibilityLabel).toContain('Sign in');
    await fireEvent.press(row);
    expect(mockRouter.push).toHaveBeenCalledWith({ pathname: '/account/sign-in', params: { from: 'menu' } });
  });

  it('signed in: the email, then "VIPER 1 · Free"; pressing opens Account', async () => {
    useAccount.setState({ user: USER });
    await renderWithProviders(<MissionsAccountRow />);
    expect(screen.getByText('viper1@ridgeline.team')).toBeTruthy();
    expect(screen.getByText('VIPER 1 · Free')).toBeTruthy();
    expect(screen.queryByText('Sign in')).toBeNull();
    await fireEvent.press(screen.getByTestId('missions-account-row'));
    expect(mockRouter.push).toHaveBeenCalledWith('/account');
  });

  it('signed in without a callsign: the second line is "Free"', async () => {
    useAccount.setState({ user: { ...USER, preferred_callsign: '' } });
    await renderWithProviders(<MissionsAccountRow />);
    expect(screen.getByText('Free')).toBeTruthy();
  });

  it('unconfirmed: the second line is "Confirm your email" in amber', async () => {
    useAccount.setState({ user: { ...USER, email_confirmed: false } });
    await renderWithProviders(<MissionsAccountRow />);
    expect(screen.getByText('Confirm your email').props.className).toContain('text-accent');
  });

  it('is hidden when accounts are not available in this build', async () => {
    process.env.EXPO_PUBLIC_API_URL = '';
    await renderWithProviders(<MissionsAccountRow />);
    expect(screen.queryByTestId('missions-account-row')).toBeNull();
  });
});
