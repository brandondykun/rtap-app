import { fireEvent, screen } from '@testing-library/react-native';
import * as Clipboard from 'expo-clipboard';

import type { components } from '@/lib/api/schema';
import { DEFAULT_ACCOUNT, useAccount } from '@/stores/account';
import { renderWithProviders } from '@/test-utils/render';

import { MissionsAccountPanel } from './MissionsAccountPanel';

const mockRouter = { push: jest.fn(), replace: jest.fn(), back: jest.fn() };
jest.mock('expo-router', () => ({ useRouter: () => mockRouter }));
jest.mock('expo-clipboard', () => ({ setStringAsync: jest.fn(async () => true) }));

type User = components['schemas']['User'];
const USER: User = {
  id: 'u1',
  email: 'userone@email.com',
  email_confirmed: true,
  public_id: 'UQRT-9HKU',
  preferred_callsign: 'WHITE RABBIT',
  date_joined: '2026-11-20T00:00:00Z',
};

const apiUrl = process.env.EXPO_PUBLIC_API_URL;

beforeEach(() => {
  useAccount.setState(DEFAULT_ACCOUNT);
  jest.clearAllMocks();
  process.env.EXPO_PUBLIC_API_URL = apiUrl;
});
afterAll(() => {
  process.env.EXPO_PUBLIC_API_URL = apiUrl;
});

describe.each([false, true])('MissionsAccountPanel (landscape: %p)', (landscape) => {
  it('shows RTAP at the top', async () => {
    await renderWithProviders(<MissionsAccountPanel landscape={landscape} />);
    expect(screen.getByText('RTAP')).toBeTruthy();
  });

  it('signed in: initials, callsign, email and ID; Account opens the account screen', async () => {
    useAccount.setState({ user: USER });
    await renderWithProviders(<MissionsAccountPanel landscape={landscape} />);
    expect(screen.getByText('WR')).toBeTruthy();
    expect(screen.getByText('WHITE RABBIT')).toBeTruthy();
    expect(screen.getByText('userone@email.com')).toBeTruthy();
    expect(screen.getByText('UQRT-9HKU')).toBeTruthy();
    expect(screen.getByTestId('account-status-dot').props.className).toContain('bg-success');
    await fireEvent.press(screen.getByRole('button', { name: 'Account' }));
    expect(mockRouter.push).toHaveBeenCalledWith('/account');
  });

  it('signed in: the ID chip copies the public ID', async () => {
    useAccount.setState({ user: USER });
    await renderWithProviders(<MissionsAccountPanel landscape={landscape} />);
    await fireEvent.press(screen.getByRole('button', { name: 'Copy public ID' }));
    expect(Clipboard.setStringAsync).toHaveBeenCalledWith('UQRT-9HKU');
    expect(screen.getByRole('button', { name: 'Copied' })).toBeTruthy();
  });

  it('unconfirmed email: the dot is amber', async () => {
    useAccount.setState({ user: { ...USER, email_confirmed: false } });
    await renderWithProviders(<MissionsAccountPanel landscape={landscape} />);
    expect(screen.getByTestId('account-status-dot').props.className).toContain('bg-accent');
  });

  it('no callsign: a person icon, and the email as the name', async () => {
    useAccount.setState({ user: { ...USER, preferred_callsign: '' } });
    await renderWithProviders(<MissionsAccountPanel landscape={landscape} />);
    expect(screen.queryByText('WR')).toBeNull();
    expect(screen.getByTestId('account-avatar-icon')).toBeTruthy();
    expect(screen.getAllByText('userone@email.com')).toHaveLength(1);
  });

  it('signed out: GUEST, why to sign in, Sign in and Create account (back to Missions after)', async () => {
    await renderWithProviders(<MissionsAccountPanel landscape={landscape} />);
    expect(screen.getByText('GUEST')).toBeTruthy();
    expect(screen.getByText('Missions stay on this phone. Sign in to get a callsign your team can see.')).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Account' })).toBeNull();
    await fireEvent.press(screen.getByRole('button', { name: 'Sign in' }));
    expect(mockRouter.push).toHaveBeenLastCalledWith({ pathname: '/account/sign-in', params: { from: 'menu' } });
    mockRouter.push.mockClear();
    await fireEvent.press(screen.getByRole('button', { name: 'Create account' }));
    // Create account always sits over Sign in, which its finish steps count on.
    expect(mockRouter.push.mock.calls).toEqual([
      [{ pathname: '/account/sign-in', params: { from: 'menu' } }],
      [{ pathname: '/account/register', params: { from: 'menu' } }],
    ]);
  });

  it('accounts unavailable in this build: only RTAP', async () => {
    process.env.EXPO_PUBLIC_API_URL = '';
    useAccount.setState({ user: USER });
    await renderWithProviders(<MissionsAccountPanel landscape={landscape} />);
    expect(screen.getByText('RTAP')).toBeTruthy();
    expect(screen.queryByText('GUEST')).toBeNull();
    expect(screen.queryByText('WHITE RABBIT')).toBeNull();
    expect(screen.queryByRole('button', { name: 'Account' })).toBeNull();
  });
});
