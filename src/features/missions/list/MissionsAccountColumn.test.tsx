import { fireEvent, screen, within } from '@testing-library/react-native';

import type { components } from '@/lib/api/schema';
import { DEFAULT_ACCOUNT, useAccount } from '@/stores/account';
import { usePhoneAccounts } from '@/stores/phone-accounts';
import { useSettings } from '@/stores/settings';
import { renderWithProviders } from '@/test-utils/render';

import { useAccountFolded, useCollapseProgress } from './account-collapse';
import { MissionsAccountColumn } from './MissionsAccountColumn';

const mockRouter = { push: jest.fn(), replace: jest.fn(), back: jest.fn() };
jest.mock('expo-router', () => ({ useRouter: () => mockRouter }));
jest.mock('expo-clipboard', () => ({ setStringAsync: jest.fn(async () => true) }));

type User = components['schemas']['User'];
const USER: User = {
  id: 'u1',
  email: 'userone@email.com',
  email_confirmed: true,
  needs_terms: false,
  public_id: 'UQRT-9HKU',
  preferred_callsign: 'WHITE RABBIT',
  date_joined: '2026-11-20T00:00:00Z',
  subscription: null, subscription_ended_at: null, op_passes: [], live_locations: false, max_hosted_missions: 100,
};

const apiUrl = process.env.EXPO_PUBLIC_API_URL;

// The screen owns the fold's progress (its backdrop follows it too); this stands in for it.
function Column() {
  const progress = useCollapseProgress(useAccountFolded());
  return <MissionsAccountColumn width={270} progress={progress} bottomInset={0} />;
}

beforeEach(() => {
  useAccount.setState(DEFAULT_ACCOUNT);
  useSettings.setState({ accountCollapsed: false });
  jest.clearAllMocks();
  process.env.EXPO_PUBLIC_API_URL = apiUrl;
});
afterAll(() => {
  process.env.EXPO_PUBLIC_API_URL = apiUrl;
});

describe('MissionsAccountColumn (landscape)', () => {
  it.each([
    ['signed in', USER, 'Hide account', 'userone@email.com'],
    ['signed out', null, 'Hide sign in', 'Sign in to join your team'],
  ])('%s: RTAP and ‹ stay put at the top while what is under them scrolls', async (_, user, hide, below) => {
    useAccount.setState({ user });
    await renderWithProviders(<Column />);
    const scroll = screen.getByTestId('missions-account-scroll');
    expect(within(scroll).queryByText('RTAP')).toBeNull();
    expect(within(scroll).queryByRole('button', { name: hide })).toBeNull();
    expect(screen.getByText('RTAP')).toBeTruthy();
    expect(screen.getByRole('button', { name: hide })).toBeTruthy();
    expect(within(scroll).getByText(below)).toBeTruthy();
  });


  it('signed in, open: RTAP, the profile and Account at the bottom; ‹ folds it to the rail', async () => {
    useAccount.setState({ user: USER });
    await renderWithProviders(<Column />);
    expect(screen.getByText('RTAP')).toBeTruthy();
    expect(screen.getByText('userone@email.com')).toBeTruthy();
    expect(screen.getByText('UQRT-9HKU')).toBeTruthy();
    // The rail is there but hidden while the column is open.
    expect(screen.queryByRole('button', { name: 'Show account' })).toBeNull();
    await fireEvent.press(screen.getByRole('button', { name: 'Account' }));
    expect(mockRouter.push).toHaveBeenCalledWith('/account');
    await fireEvent.press(screen.getByRole('button', { name: 'Hide account' }));
    expect(useSettings.getState().accountCollapsed).toBe(true);
  });

  it('signed in, rail: › opens it, the avatar and callsign open it too, and the person button opens Account', async () => {
    useAccount.setState({ user: USER });
    useSettings.setState({ accountCollapsed: true });
    await renderWithProviders(<Column />);
    expect(screen.queryByText('userone@email.com')).toBeNull();
    expect(screen.getByText('WHITE RABBIT')).toBeTruthy();
    expect(screen.getByText('WR')).toBeTruthy();
    await fireEvent.press(screen.getByRole('button', { name: 'Account' }));
    expect(mockRouter.push).toHaveBeenCalledWith('/account');
    await fireEvent.press(screen.getByRole('button', { name: 'WHITE RABBIT. Show account' }));
    expect(useSettings.getState().accountCollapsed).toBe(false);
    await fireEvent.press(screen.getByRole('button', { name: 'Hide account' }));
    await fireEvent.press(screen.getByRole('button', { name: 'Show account' }));
    expect(useSettings.getState().accountCollapsed).toBe(false);
  });

  it('signed out, open: NOT SIGNED IN, the prompt and the buttons', async () => {
    await renderWithProviders(<Column />);
    expect(screen.getByText('NOT SIGNED IN')).toBeTruthy();
    expect(screen.getByRole('header', { name: 'Sign in to join your team' })).toBeTruthy();
    expect(screen.getByText('Get a callsign your team can see and share missions.')).toBeTruthy();
    await fireEvent.press(screen.getByRole('button', { name: 'Create account' }));
    expect(mockRouter.push).toHaveBeenLastCalledWith({ pathname: '/account/register', params: { from: 'menu' } });
    await fireEvent.press(screen.getByRole('button', { name: 'Hide sign in' }));
    expect(useSettings.getState().accountCollapsed).toBe(true);
  });

  it('signed out with two accounts, the picker is in the account section', async () => {
    usePhoneAccounts.setState({
      accounts: [
        { userId: 'a', publicId: 'A', callsign: 'WHITE RABBIT', email: 'a@email.com', file: 'rtap.db' },
        { userId: 'b', publicId: 'B', callsign: 'BLUE FOX', email: 'b@email.com', file: 'rtap-b.db' },
      ],
      openUserId: 'a',
    });
    await renderWithProviders(<Column />);
    expect(screen.getByRole('button', { name: 'Missions of a@email.com, WHITE RABBIT. Choose account' })).toBeTruthy();
  });

  it('signed out, rail: a nudge on ›, NOT SIGNED IN up the side, and a Sign in button', async () => {
    useSettings.setState({ accountCollapsed: true });
    await renderWithProviders(<Column />);
    expect(screen.queryByRole('header', { name: 'Sign in to join your team' })).toBeNull();
    expect(screen.getByTestId('sign-in-nudge')).toBeTruthy();
    await fireEvent.press(screen.getByRole('button', { name: 'Sign in' }));
    expect(mockRouter.push).toHaveBeenCalledWith({ pathname: '/account/sign-in', params: { from: 'menu' } });
    await fireEvent.press(screen.getByRole('button', { name: 'Not signed in. Show sign in' }));
    expect(useSettings.getState().accountCollapsed).toBe(false);
  });

  it('accounts unavailable in this build: RTAP only, never folded', async () => {
    process.env.EXPO_PUBLIC_API_URL = '';
    useSettings.setState({ accountCollapsed: true });
    await renderWithProviders(<Column />);
    expect(screen.getByText('RTAP')).toBeTruthy();
    expect(screen.queryByRole('button', { name: /Show|Hide|Sign in/ })).toBeNull();
  });
});
