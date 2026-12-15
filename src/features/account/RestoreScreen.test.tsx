import { fireEvent, screen, waitFor } from '@testing-library/react-native';

import type { components } from '@/lib/api/schema';
import { NO_CONNECTION } from '@/lib/api/errors';
import { DEFAULT_ACCOUNT, useAccount } from '@/stores/account';
import { useMenu } from '@/stores/menu';
import { renderWithProviders } from '@/test-utils/render';

import { reconcileCallsign } from './callsign-sync';
import { deviceLabel } from './device-label';
import { RestoreScreen } from './RestoreScreen';
import { clearRestorePassword, handOffRestorePassword, restorePassword } from './restore-handoff';

const mockRouter = { push: jest.fn(), replace: jest.fn(), back: jest.fn(), dismiss: jest.fn() };
jest.mock('expo-router', () => ({ useRouter: () => mockRouter, get router() { return mockRouter; } }));
jest.mock('./callsign-sync', () => ({ reconcileCallsign: jest.fn(async () => {}), saveCallsign: jest.fn() }));

const mockDims = { width: 390, height: 844, scale: 3, fontScale: 1 };
jest.mock('react-native/Libraries/Utilities/useWindowDimensions', () => ({ __esModule: true, default: () => mockDims }));

const secureStore = jest.requireMock('expo-secure-store') as { __store: Map<string, string> };

const USER: components['schemas']['User'] = {
  id: '6f1c1f9e-6b3c-4c8e-9f27-2d6f0c0a1b2c',
  email: 'viper1@ridgeline.team',
  email_confirmed: true,
  needs_terms: false,
  public_id: 'VPR123',
  date_joined: '2026-11-01T00:00:00Z',
  subscription: null, subscription_ended_at: null, op_passes: [], live_locations: false, max_hosted_missions: 100,
};
const AUTH: components['schemas']['AuthResponse'] = {
  user: USER,
  tokens: {
    access: 'access-1',
    refresh: 'refresh-1',
    access_expires_at: new Date(Date.now() + 15 * 60_000).toISOString(),
    refresh_expires_at: new Date(Date.now() + 30 * 24 * 3600_000).toISOString(),
  },
};
/** Noon UTC, so the dates read the same in any test machine's time zone. */
const DUE = '2026-12-11T12:00:00Z';
const NOW = Date.parse('2026-11-18T12:00:00Z');

const fetchMock = jest.fn();
const json = (status: number, body: unknown) => new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });

beforeEach(() => {
  secureStore.__store.clear();
  fetchMock.mockReset();
  globalThis.fetch = fetchMock as unknown as typeof fetch;
  jest.spyOn(Date, 'now').mockReturnValue(NOW);
  useAccount.setState(DEFAULT_ACCOUNT);
  useMenu.getState().closeMenu();
  for (const fn of Object.values(mockRouter)) fn.mockClear();
  jest.mocked(reconcileCallsign).mockClear();
  clearRestorePassword();
  Object.assign(mockDims, { width: 390, height: 844 });
});

afterEach(() => jest.restoreAllMocks());

const restore = () => fireEvent.press(screen.getByRole('button', { name: 'Restore account' }));

describe('RestoreScreen', () => {
  it('shows the address, when it is deleted, how long is left of the 30 days, RESTORE ACCOUNT and SIGN OUT', async () => {
    handOffRestorePassword('correct horse');
    await renderWithProviders(<RestoreScreen email="viper1@ridgeline.team" from="welcome" due={DUE} withPassword />);
    expect(screen.getByText('◆ PENDING DELETION').props.className).toContain('text-danger');
    expect(screen.getByRole('header', { name: 'Restore account?' })).toBeTruthy();
    expect(screen.getByText('viper1@ridgeline.team').props.className).toContain('text-text');
    expect(screen.getByText(/is scheduled for deletion\. Restore it to keep your missions, units and points\./)).toBeTruthy();
    expect(screen.getByText('DELETES IN')).toBeTruthy();
    expect(screen.getByText('Dec 11, 2026')).toBeTruthy();
    expect(screen.getByText('23').props.className).toContain('text-accent');
    expect(screen.getByText('days')).toBeTruthy();
    expect(screen.getByText('Requested Nov 11')).toBeTruthy();
    expect(screen.getByText('30-day window')).toBeTruthy();
    // The bar: the days gone, then the days left in amber.
    expect(screen.getByTestId('restore-elapsed')).toHaveStyle({ flexGrow: 7 });
    expect(screen.getByTestId('restore-left')).toHaveStyle({ flexGrow: 23 });
    expect(screen.getByRole('button', { name: 'Sign out' })).toBeTruthy();
    expect(screen.getByText('Signing out keeps the deletion scheduled.')).toBeTruthy();
    // From Sign in the password is already known: no field, and no back arrow.
    expect(screen.queryByLabelText('Password')).toBeNull();
    expect(screen.queryByRole('button', { name: 'Back' })).toBeNull();
  });

  it('in landscape: the warning on the left, the card and buttons on the right', async () => {
    Object.assign(mockDims, { width: 844, height: 390 });
    handOffRestorePassword('correct horse');
    await renderWithProviders(<RestoreScreen email="viper1@ridgeline.team" from="welcome" due={DUE} withPassword />);
    expect(screen.getByTestId('auth-landscape')).toBeTruthy();
    expect(screen.getByText('◆ PENDING DELETION')).toBeTruthy();
    expect(screen.queryByTestId('auth-mark')).toBeNull();
    expect(screen.getByText('Keeps the deletion scheduled.')).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Restore account' })).toBeTruthy();
  });

  it('RESTORE sends the handed-over password and signs in, then goes to the missions', async () => {
    fetchMock.mockResolvedValue(json(200, AUTH));
    handOffRestorePassword('correct horse');
    await renderWithProviders(<RestoreScreen email="viper1@ridgeline.team" from="welcome" due={DUE} withPassword />);
    await restore();
    await waitFor(() => expect(mockRouter.replace).toHaveBeenCalledWith('/'));
    const req = fetchMock.mock.calls[0][0] as Request;
    expect(req.url).toBe('http://api.test/api/v1/auth/restore/');
    expect(await req.json()).toEqual({ email: 'viper1@ridgeline.team', password: 'correct horse', device_label: deviceLabel() });
    expect(useAccount.getState().user).toEqual(USER);
    expect(reconcileCallsign).toHaveBeenCalledWith(USER, { quiet: false });
    // Sign in sits under Restore: both go.
    expect(mockRouter.dismiss).toHaveBeenCalledWith(1);
    expect(restorePassword()).toBeNull();
  });

  it('from the menu, RESTORE closes Restore, Sign in and the menu', async () => {
    fetchMock.mockResolvedValue(json(200, AUTH));
    handOffRestorePassword('correct horse');
    useMenu.getState().openMenu('app.root', {});
    await renderWithProviders(<RestoreScreen email="viper1@ridgeline.team" from="menu" due={DUE} withPassword />);
    await restore();
    await waitFor(() => expect(mockRouter.dismiss).toHaveBeenCalledWith(2));
    expect(useMenu.getState().stack).toEqual([]);
    expect(mockRouter.replace).not.toHaveBeenCalled();
  });

  it('closes as many screens as are open: from Create account (Sign in, Create account, Restore) that is three', async () => {
    fetchMock.mockResolvedValue(json(200, AUTH));
    await renderWithProviders(<RestoreScreen email="viper1@ridgeline.team" from="welcome" due={DUE} screens={3} />);
    await fireEvent.changeText(screen.getByLabelText('Password'), 'typed here');
    await restore();
    await waitFor(() => expect(mockRouter.replace).toHaveBeenCalledWith('/'));
    expect(mockRouter.dismiss).toHaveBeenCalledWith(2);
  });

  it('from the menu, from Create account, closes all three and the menu', async () => {
    fetchMock.mockResolvedValue(json(200, AUTH));
    useMenu.getState().openMenu('app.root', {});
    await renderWithProviders(<RestoreScreen email="viper1@ridgeline.team" from="menu" due={DUE} screens={3} />);
    await fireEvent.changeText(screen.getByLabelText('Password'), 'typed here');
    await restore();
    await waitFor(() => expect(mockRouter.dismiss).toHaveBeenCalledWith(3));
    expect(useMenu.getState().stack).toEqual([]);
  });

  it('with no password handed over (from Create account), asks for it, with Forgot?', async () => {
    fetchMock.mockResolvedValue(json(200, AUTH));
    await renderWithProviders(<RestoreScreen email="viper1@ridgeline.team" from="welcome" due={DUE} />);
    const field = screen.getByLabelText('Password');
    expect(field.props).toMatchObject({ textContentType: 'password', autoComplete: 'current-password' });
    await fireEvent.press(screen.getByRole('button', { name: 'Forgot?' }));
    expect(mockRouter.push).toHaveBeenCalledWith({ pathname: '/account/forgot', params: { email: 'viper1@ridgeline.team', from: 'welcome', screens: '3' } });
    await restore();
    expect(screen.getByText('Enter your password.')).toBeTruthy();
    expect(fetchMock).not.toHaveBeenCalled();
    await fireEvent.changeText(field, 'typed here');
    await restore();
    await waitFor(() => expect(mockRouter.replace).toHaveBeenCalledWith('/'));
    expect(await (fetchMock.mock.calls[0][0] as Request).json()).toMatchObject({ password: 'typed here' });
  });

  it('a wrong password says so under the button', async () => {
    fetchMock.mockResolvedValue(json(401, { code: 'invalid_credentials', detail: 'Incorrect email or password.' }));
    await renderWithProviders(<RestoreScreen email="viper1@ridgeline.team" from="welcome" due={DUE} />);
    await fireEvent.changeText(screen.getByLabelText('Password'), 'nope');
    await restore();
    expect(await screen.findByText('Wrong email or password.')).toBeTruthy();
    expect(screen.getByLabelText('Password').props.value).toBe('nope');
  });

  it('with no connection, says so', async () => {
    fetchMock.mockRejectedValue(new TypeError('Network request failed'));
    handOffRestorePassword('correct horse');
    await renderWithProviders(<RestoreScreen email="viper1@ridgeline.team" from="welcome" due={DUE} withPassword />);
    await restore();
    expect(await screen.findByText(NO_CONNECTION)).toBeTruthy();
    expect(useAccount.getState().user).toBeNull();
  });

  it('SIGN OUT leaves without restoring and forgets the password', async () => {
    handOffRestorePassword('correct horse');
    await renderWithProviders(<RestoreScreen email="viper1@ridgeline.team" from="welcome" due={DUE} withPassword />);
    await fireEvent.press(screen.getByRole('button', { name: 'Sign out' }));
    expect(mockRouter.back).toHaveBeenCalled();
    expect(restorePassword()).toBeNull();
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('without a date, leaves the countdown out', async () => {
    await renderWithProviders(<RestoreScreen email="viper1@ridgeline.team" from="welcome" />);
    expect(screen.queryByText('DELETES IN')).toBeNull();
    expect(screen.getByRole('button', { name: 'Restore account' })).toBeTruthy();
  });
});
