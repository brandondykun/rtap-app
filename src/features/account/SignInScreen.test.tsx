import { fireEvent, screen, waitFor, within } from '@testing-library/react-native';

import type { components } from '@/lib/api/schema';
import { NO_CONNECTION } from '@/lib/api/errors';
import { loadTokens } from '@/lib/api/tokens';
import { DEFAULT_ACCOUNT, useAccount } from '@/stores/account';
import { useMenu } from '@/stores/menu';
import { DEFAULT_PROFILE, useProfile } from '@/stores/profile';
import { createMission } from '@/features/missions/commands';
import { makeTestContext } from '@/lib/db/test-database';
import { usePhoneAccounts } from '@/stores/phone-accounts';
import { renderWithProviders } from '@/test-utils/render';

import { reconcileCallsign } from './callsign-sync';
import { NOT_SAVED } from './request';
import { deviceLabel } from './device-label';
import { restorePassword } from './restore-handoff';
import { DEV_ACCOUNTS_HINT, devAccounts } from '@/features/dev/DevAccountsDialog';

import { SignInScreen } from './SignInScreen';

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
  public_id: 'VPR123',
  preferred_callsign: 'VIPER 1',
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

const fetchMock = jest.fn();
const json = (status: number, body: unknown) => new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });

beforeEach(() => {
  secureStore.__store.clear();
  fetchMock.mockReset();
  globalThis.fetch = fetchMock as unknown as typeof fetch;
  useAccount.setState(DEFAULT_ACCOUNT);
  useProfile.setState(DEFAULT_PROFILE);
  useMenu.getState().closeMenu();
  for (const fn of Object.values(mockRouter)) fn.mockClear();
  jest.mocked(reconcileCallsign).mockClear();
  Object.assign(mockDims, { width: 390, height: 844 });
});

const email = () => screen.getByLabelText('Email');
const password = () => screen.getByLabelText('Password');

async function fillIn(e = 'viper1@ridgeline.team', p = 'correct horse') {
  await fireEvent.changeText(email(), e);
  await fireEvent.changeText(password(), p);
}

async function signIn() {
  await fireEvent.press(screen.getByRole('button', { name: 'Sign in' }));
}

describe('SignInScreen', () => {
  it('in portrait: WELCOME BACK, the fields with Forgot?, SIGN IN, OR, Continue without an account and Create account', async () => {
    await renderWithProviders(<SignInScreen from="welcome" />);
    expect(screen.getByTestId('auth-portrait')).toBeTruthy();
    expect(screen.getByText('◆ WELCOME BACK')).toBeTruthy();
    expect(screen.getByRole('header', { name: 'Sign in' })).toBeTruthy();
    expect(screen.getByText('Pick up where your team left off.')).toBeTruthy();
    expect(screen.getByText('EMAIL')).toBeTruthy();
    expect(screen.getByText('PASSWORD')).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Forgot?' })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Show password' })).toBeTruthy();
    expect(screen.getByText('OR')).toBeTruthy();
    expect(screen.getByText('CONTINUE WITHOUT AN ACCOUNT')).toBeTruthy();
    expect(screen.getByText('New to RTAP?', { exact: false })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Create account' })).toBeTruthy();
  });

  it('lets the device fill in the saved email and password', async () => {
    await renderWithProviders(<SignInScreen from="welcome" />);
    expect(email().props).toMatchObject({ textContentType: 'emailAddress', autoComplete: 'email', keyboardType: 'email-address', autoCapitalize: 'none' });
    expect(password().props).toMatchObject({ textContentType: 'password', autoComplete: 'current-password', secureTextEntry: true });
  });

  it('in landscape: Create account and Continue without an account on the left, the form on the right', async () => {
    Object.assign(mockDims, { width: 844, height: 390 });
    await renderWithProviders(<SignInScreen from="welcome" />);
    expect(screen.getByTestId('auth-landscape')).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Create account' })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Continue without an account' })).toBeTruthy();
    expect(screen.queryByText('OR')).toBeNull();
    const form = within(screen.getByTestId('auth-form'));
    expect(form.getByLabelText('Email')).toBeTruthy();
    expect(form.getByRole('button', { name: 'Sign in' })).toBeTruthy();
    expect(form.queryByRole('button', { name: 'Create account' })).toBeNull();
  });

  it('signs in with the email, password and this device, then goes to the missions', async () => {
    fetchMock.mockResolvedValue(json(200, AUTH));
    await renderWithProviders(<SignInScreen from="welcome" />);
    await fillIn(' viper1@ridgeline.team ');
    await signIn();
    await waitFor(() => expect(mockRouter.replace).toHaveBeenCalledWith('/'));
    const req = fetchMock.mock.calls[0][0] as Request;
    expect(req.method).toBe('POST');
    expect(req.url).toBe('http://api.test/api/v1/auth/login/');
    expect(await req.json()).toEqual({ email: 'viper1@ridgeline.team', password: 'correct horse', device_label: deviceLabel() });
    expect(useAccount.getState().user).toEqual(USER);
    expect((await loadTokens())?.access).toBe('access-1');
    expect(reconcileCallsign).toHaveBeenCalledWith(USER, { quiet: false });
    expect(mockRouter.dismiss).not.toHaveBeenCalled();
  });

  describe("the first account on a device that has missions", () => {
    async function withMissions() {
      usePhoneAccounts.setState({ accounts: [], openUserId: null });
      fetchMock.mockImplementation(async () => json(200, AUTH));
      const ctx = makeTestContext();
      await createMission(ctx, { name: 'Op Iron' });
      await createMission(ctx, { name: 'Op Steel' });
      await renderWithProviders(<SignInScreen from="welcome" />, ctx);
      await fillIn();
      await signIn();
      return screen.findByRole('header', { name: "Add this device's missions to your account?" });
    }

    it("asks before the device's missions join the account, naming how many and the account", async () => {
      await withMissions();
      expect(
        screen.getByText(
          'This device has 2 missions. Signing in adds them to viper1@ridgeline.team. If the account has synced ' +
            'missions from another device, the two lists will combine.\n\nTo keep them separate, cancel and create a new account instead.',
        ),
      ).toBeTruthy();
      expect(useAccount.getState().user).toBeNull();
      expect(usePhoneAccounts.getState().accounts).toEqual([]);
    });

    it('Add and sign in finishes the sign-in with the missions', async () => {
      await withMissions();
      await fireEvent.press(screen.getByRole('button', { name: 'Add and sign in' }));
      await waitFor(() => expect(mockRouter.replace).toHaveBeenCalledWith('/'));
      expect(useAccount.getState().user).toEqual(USER);
      expect(usePhoneAccounts.getState().accounts.map((a) => a.file)).toEqual(['rtap.db']);
    });

    it('Cancel ends the new session and stays signed out on Sign in, the missions not tied to any account', async () => {
      await withMissions();
      await fireEvent.press(screen.getByRole('button', { name: 'Cancel' }));
      await waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(2));
      expect((fetchMock.mock.calls[1][0] as Request).url).toBe('http://api.test/api/v1/auth/logout/');
      expect(useAccount.getState().user).toBeNull();
      expect(await loadTokens()).toBeNull();
      expect(usePhoneAccounts.getState().accounts).toEqual([]);
      expect(mockRouter.replace).not.toHaveBeenCalled();
      expect(screen.getByRole('button', { name: 'Sign in' })).toBeTruthy();
    });
  });

  it('opened from the menu, a sign-in closes the menu and returns to the map', async () => {
    fetchMock.mockResolvedValue(json(200, AUTH));
    useMenu.getState().openMenu('app.root', {});
    await renderWithProviders(<SignInScreen from="menu" />);
    await fillIn();
    await signIn();
    await waitFor(() => expect(mockRouter.dismiss).toHaveBeenCalledWith(1));
    expect(useMenu.getState().stack).toEqual([]);
    expect(mockRouter.replace).not.toHaveBeenCalled();
  });

  it('if the device can\'t keep the session, says so (not "no connection") and stays', async () => {
    fetchMock.mockResolvedValue(json(200, AUTH));
    jest.mocked(jest.requireMock('expo-secure-store').setItemAsync).mockRejectedValueOnce(new Error('keychain'));
    await renderWithProviders(<SignInScreen from="welcome" />);
    await fillIn();
    await signIn();
    expect(await screen.findByText(NOT_SAVED)).toBeTruthy();
    expect(screen.queryByText(NO_CONNECTION)).toBeNull();
    expect(mockRouter.replace).not.toHaveBeenCalled();
  });

  it('a wrong password says so under the button and keeps what was typed', async () => {
    fetchMock.mockResolvedValue(json(401, { code: 'invalid_credentials', detail: 'Incorrect email or password.' }));
    await renderWithProviders(<SignInScreen from="welcome" />);
    await fillIn();
    await signIn();
    expect(await screen.findByText('Wrong email or password.')).toBeTruthy();
    expect(email().props.value).toBe('viper1@ridgeline.team');
    expect(password().props.value).toBe('correct horse');
    expect(useAccount.getState().user).toBeNull();
    expect(mockRouter.replace).not.toHaveBeenCalled();
  });

  it('with no connection, says so and keeps what was typed', async () => {
    fetchMock.mockRejectedValue(new TypeError('Network request failed'));
    await renderWithProviders(<SignInScreen from="welcome" />);
    await fillIn();
    await signIn();
    expect(await screen.findByText(NO_CONNECTION)).toBeTruthy();
    expect(screen.getByText(NO_CONNECTION).props.className).toContain('text-danger');
    expect(password().props.value).toBe('correct horse');
  });

  it('shows the server\'s own message for other refusals, and field errors under their field', async () => {
    fetchMock.mockResolvedValue(json(400, { code: 'invalid', detail: 'Check the fields.', fields: { email: ['Enter a valid email address.'] } }));
    await renderWithProviders(<SignInScreen from="welcome" />);
    await fillIn('viper1@');
    await signIn();
    expect(await screen.findByText('Enter a valid email address.')).toBeTruthy();
  });

  it('asks for an email and password before sending anything', async () => {
    await renderWithProviders(<SignInScreen from="welcome" />);
    await signIn();
    expect(screen.getByText('Enter your email.')).toBeTruthy();
    expect(screen.getByText('Enter your password.')).toBeTruthy();
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('an account scheduled for deletion opens Restore with its date, the password handed over in memory only', async () => {
    fetchMock.mockResolvedValue(
      json(403, { code: 'account_pending_deletion', detail: 'This account is scheduled for deletion.', data: { deletion_due_at: '2026-12-11T12:00:00Z' } }),
    );
    await renderWithProviders(<SignInScreen from="welcome" />);
    await fillIn();
    await signIn();
    await waitFor(() =>
      expect(mockRouter.push).toHaveBeenCalledWith({
        pathname: '/account/restore',
        params: { email: 'viper1@ridgeline.team', from: 'welcome', password: '1', due: '2026-12-11T12:00:00Z' },
      }),
    );
    expect(JSON.stringify(mockRouter.push.mock.calls)).not.toContain('correct horse');
    expect(restorePassword()).toBe('correct horse');
    expect(useAccount.getState().user).toBeNull();
  });

  it('Continue without an account from the welcome goes to the missions with no account', async () => {
    await renderWithProviders(<SignInScreen from="welcome" />);
    await fireEvent.press(screen.getByRole('button', { name: 'Continue without an account' }));
    expect(mockRouter.replace).toHaveBeenCalledWith('/');
    expect(useAccount.getState()).toMatchObject({ user: null, pendingCallsigns: {} });
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('opened from the menu, Continue without an account and back just close it', async () => {
    useMenu.getState().openMenu('app.root', {});
    await renderWithProviders(<SignInScreen from="menu" />);
    await fireEvent.press(screen.getByRole('button', { name: 'Continue without an account' }));
    await fireEvent.press(screen.getByRole('button', { name: 'Back' }));
    expect(mockRouter.back).toHaveBeenCalledTimes(2);
    expect(mockRouter.replace).not.toHaveBeenCalled();
    expect(useMenu.getState().stack).toHaveLength(1);
  });

  it('back from the first-launch sign-in returns to the welcome', async () => {
    await renderWithProviders(<SignInScreen from="welcome" />);
    await fireEvent.press(screen.getByRole('button', { name: 'Back' }));
    expect(mockRouter.replace).toHaveBeenCalledWith('/welcome');
  });

  it('Forgot? takes the typed email along; Create account opens registration', async () => {
    await renderWithProviders(<SignInScreen from="welcome" />);
    await fireEvent.changeText(email(), 'viper1@ridgeline.team');
    await fireEvent.press(screen.getByRole('button', { name: 'Forgot?' }));
    expect(mockRouter.push).toHaveBeenCalledWith({ pathname: '/account/forgot', params: { email: 'viper1@ridgeline.team', from: 'welcome', screens: '2' } });
    await fireEvent.press(screen.getByRole('button', { name: 'Create account' }));
    expect(mockRouter.push).toHaveBeenCalledWith({ pathname: '/account/register', params: { from: 'welcome' } });
  });
});

describe('SignInScreen dev accounts (dev builds only)', () => {
  // Made-up accounts: the real ones live only in the git-ignored map/.env.development.local.
  const FAKE = 'alpha@test.dev:alpha-pass!, bravo@test.dev:bravo:pass, charlie@test.dev:charlie-pass';
  const saved = process.env.EXPO_PUBLIC_DEV_ACCOUNTS;
  beforeEach(() => {
    process.env.EXPO_PUBLIC_DEV_ACCOUNTS = FAKE;
  });
  afterEach(() => {
    process.env.EXPO_PUBLIC_DEV_ACCOUNTS = saved;
  });

  it('Dev accounts lists them as User 1, User 2…; picking one fills in its email and password and closes the list', async () => {
    await renderWithProviders(<SignInScreen from="welcome" />);
    await fireEvent.press(screen.getByRole('button', { name: 'Dev accounts' }));
    const list = screen.getByTestId('dev-accounts');
    for (const name of ['User 1', 'User 2', 'User 3']) expect(within(list).getByRole('button', { name })).toBeTruthy();
    expect(within(list).getByText('bravo@test.dev')).toBeTruthy();
    await fireEvent.press(within(list).getByRole('button', { name: 'User 2' }));
    expect(email().props.value).toBe('bravo@test.dev');
    // Split at the first colon only: a password may hold one.
    expect(password().props.value).toBe('bravo:pass');
    expect(screen.queryByTestId('dev-accounts')).toBeNull();
  });

  it('with none set, says where to add them', async () => {
    process.env.EXPO_PUBLIC_DEV_ACCOUNTS = '';
    await renderWithProviders(<SignInScreen from="welcome" />);
    await fireEvent.press(screen.getByRole('button', { name: 'Dev accounts' }));
    expect(within(screen.getByTestId('dev-accounts')).getByText(DEV_ACCOUNTS_HINT)).toBeTruthy();
  });

  it('Cancel closes the list and fills nothing', async () => {
    await renderWithProviders(<SignInScreen from="welcome" />);
    await fireEvent.press(screen.getByRole('button', { name: 'Dev accounts' }));
    await fireEvent.press(within(screen.getByTestId('dev-accounts')).getByRole('button', { name: 'Cancel' }));
    expect(screen.queryByTestId('dev-accounts')).toBeNull();
    expect(email().props.value).toBe('');
  });

  it('is not there in a release build, and reads no accounts there', async () => {
    const g = global as unknown as { __DEV__: boolean };
    const dev = g.__DEV__;
    g.__DEV__ = false;
    try {
      expect(devAccounts()).toEqual([]);
      await renderWithProviders(<SignInScreen from="welcome" />);
      expect(screen.queryByRole('button', { name: 'Dev accounts' })).toBeNull();
    } finally {
      g.__DEV__ = dev;
    }
  });
});
