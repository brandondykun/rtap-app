import { fireEvent, screen } from '@testing-library/react-native';

import type { components } from '@/lib/api/schema';
import { DEFAULT_ACCOUNT, useAccount } from '@/stores/account';
import { renderWithProviders } from '@/test-utils/render';

import { AppMenuScreen, SHEET_CLOSE_MS } from './AppMenuScreen';

const mockRouter = { push: jest.fn(), back: jest.fn() };
jest.mock('expo-router', () => ({ useRouter: () => mockRouter }));

const USER = { id: 'u1', email: 'me@test', email_confirmed: true, public_id: 'VPRC-2345', date_joined: '2026-01-01T00:00:00Z' } as components['schemas']['User'];
const apiUrl = process.env.EXPO_PUBLIC_API_URL;

beforeEach(() => {
  jest.useFakeTimers();
  jest.clearAllMocks();
  useAccount.setState(DEFAULT_ACCOUNT);
  process.env.EXPO_PUBLIC_API_URL = apiUrl;
});
afterEach(() => {
  jest.useRealTimers();
});
afterAll(() => {
  process.env.EXPO_PUBLIC_API_URL = apiUrl;
});

describe('AppMenuScreen', () => {
  it('a Menu sheet with Account then About; ✕ closes it', async () => {
    await renderWithProviders(<AppMenuScreen />);
    expect(screen.getByRole('header', { name: 'Menu' })).toBeTruthy();
    const rows = screen.getAllByRole('button').map((b) => b.props.accessibilityLabel as string);
    expect(rows).toEqual(['Close', 'Account', 'About']);
    expect(screen.getByText(/^Toolbar guide/)).toBeTruthy();
    await fireEvent.press(screen.getByRole('button', { name: 'Close' }));
    expect(mockRouter.back).toHaveBeenCalledTimes(1);
    expect(mockRouter.push).not.toHaveBeenCalled();
  });

  it('About closes the sheet, then slides the About screen in once the sheet is away', async () => {
    await renderWithProviders(<AppMenuScreen />);
    await fireEvent.press(screen.getByRole('button', { name: 'About' }));
    expect(mockRouter.back).toHaveBeenCalledTimes(1);
    // Pushed with the close, it would slide in behind the sheet and just appear.
    expect(mockRouter.push).not.toHaveBeenCalled();
    jest.advanceTimersByTime(SHEET_CLOSE_MS);
    expect(mockRouter.push).toHaveBeenCalledWith('/about');
  });

  it('a second tap while the sheet closes does nothing', async () => {
    await renderWithProviders(<AppMenuScreen />);
    await fireEvent.press(screen.getByRole('button', { name: 'About' }));
    await fireEvent.press(screen.getByRole('button', { name: 'Account' }));
    jest.advanceTimersByTime(SHEET_CLOSE_MS);
    expect(mockRouter.back).toHaveBeenCalledTimes(1);
    expect(mockRouter.push.mock.calls).toEqual([['/about']]);
  });

  it('signed in: Account shows the email and opens the account screen', async () => {
    useAccount.setState({ user: USER });
    await renderWithProviders(<AppMenuScreen />);
    expect(screen.getByText('me@test')).toBeTruthy();
    await fireEvent.press(screen.getByRole('button', { name: 'Account' }));
    expect(mockRouter.back).toHaveBeenCalledTimes(1);
    jest.advanceTimersByTime(SHEET_CLOSE_MS);
    expect(mockRouter.push).toHaveBeenCalledWith('/account');
  });

  it('signed out: Account says so and opens Sign in, which returns to the missions; it answers the accounts note', async () => {
    useAccount.setState({ accountsNote: 'show' });
    await renderWithProviders(<AppMenuScreen />);
    expect(screen.getByText('Sign in or create an account')).toBeTruthy();
    await fireEvent.press(screen.getByRole('button', { name: 'Account' }));
    jest.advanceTimersByTime(SHEET_CLOSE_MS);
    expect(mockRouter.push).toHaveBeenCalledWith({ pathname: '/account/sign-in', params: { from: 'menu' } });
    expect(useAccount.getState().accountsNote).toBe('done');
  });

  it('no account server in this build: only About', async () => {
    process.env.EXPO_PUBLIC_API_URL = '';
    await renderWithProviders(<AppMenuScreen />);
    expect(screen.queryByRole('button', { name: 'Account' })).toBeNull();
    expect(screen.getByRole('button', { name: 'About' })).toBeTruthy();
  });
});
