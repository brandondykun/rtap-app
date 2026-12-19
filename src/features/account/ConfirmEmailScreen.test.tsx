import { act, fireEvent, screen, waitFor } from '@testing-library/react-native';
import { BackHandler } from 'react-native';

import type { components } from '@/lib/api/schema';
import { NO_CONNECTION } from '@/lib/api/errors';
import { loadTokens, saveTokens } from '@/lib/api/tokens';
import { DEFAULT_ACCOUNT, useAccount } from '@/stores/account';
import { useMenu } from '@/stores/menu';
import { DEFAULT_PHONE_ACCOUNTS, usePhoneAccounts } from '@/stores/phone-accounts';
import { renderWithProviders } from '@/test-utils/render';

import { reconcileCallsign } from './callsign-sync';
import { ConfirmEmailScreen } from './ConfirmEmailScreen';

const mockRouter = { push: jest.fn(), replace: jest.fn(), back: jest.fn(), dismiss: jest.fn(), dismissAll: jest.fn() };
const mockFocus = { focused: true };
jest.mock('expo-router', () => ({
  useRouter: () => mockRouter,
  get router() { return mockRouter; },
  // Runs the effect while the screen is "focused", like the real one.
  useFocusEffect: (effect: () => void | (() => void)) => jest.requireActual('react').useEffect(() => (mockFocus.focused ? effect() : undefined), [effect]),
}));
jest.mock('./callsign-sync', () => ({ reconcileCallsign: jest.fn(async () => {}), saveCallsign: jest.fn() }));

const mockDims = { width: 390, height: 844, scale: 3, fontScale: 1 };
jest.mock('react-native/Libraries/Utilities/useWindowDimensions', () => ({ __esModule: true, default: () => mockDims }));

const secureStore = jest.requireMock('expo-secure-store') as { __store: Map<string, string> };

const USER: components['schemas']['User'] = {
  id: '6f1c1f9e-6b3c-4c8e-9f27-2d6f0c0a1b2c',
  email: 'viper1@ridgeline.team',
  email_confirmed: false,
  needs_terms: false,
  public_id: 'VPR123',
  date_joined: '2026-11-19T00:00:00Z',
  subscription: null, subscription_ended_at: null, op_passes: [], live_locations: false, max_hosted_missions: 100,
};
const tokens = (n: number) => ({
  access: `access-${n}`,
  refresh: `refresh-${n}`,
  access_expires_at: new Date(Date.now() + 15 * 60_000).toISOString(),
  refresh_expires_at: new Date(Date.now() + 30 * 24 * 3600_000).toISOString(),
});
const CONFIRMED: components['schemas']['AuthResponse'] = { user: { ...USER, email_confirmed: true }, tokens: tokens(2) };

const fetchMock = jest.fn();
const json = (status: number, body: unknown) => new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });
const calls = () => fetchMock.mock.calls.map((c) => c[0] as Request);

beforeEach(async () => {
  jest.useFakeTimers({ doNotFake: ['nextTick', 'setImmediate', 'queueMicrotask'] });
  secureStore.__store.clear();
  fetchMock.mockReset();
  globalThis.fetch = fetchMock as unknown as typeof fetch;
  useAccount.setState({ ...DEFAULT_ACCOUNT, user: USER });
  usePhoneAccounts.setState(DEFAULT_PHONE_ACCOUNTS);
  await saveTokens(tokens(1));
  useMenu.getState().closeMenu();
  for (const fn of Object.values(mockRouter)) fn.mockClear();
  jest.mocked(reconcileCallsign).mockClear();
  Object.assign(mockDims, { width: 390, height: 844 });
  mockFocus.focused = true;
});
afterEach(() => {
  jest.useRealTimers();
  jest.restoreAllMocks();
});

const code = () => screen.getByLabelText('Code');
const verify = () => screen.getByRole('button', { name: 'Verify' });
const resend = () => screen.getByRole('button', { name: /^Resend/ });
const disabled = (el: { props: { accessibilityState?: { disabled?: boolean } } }) => el.props.accessibilityState?.disabled === true;

describe('ConfirmEmailScreen', () => {
  it('opens counting down: a code was just sent, so Resend waits the 60 s', async () => {
    await renderWithProviders(<ConfirmEmailScreen from="welcome" screens={2} />);
    expect(screen.getByRole('button', { name: 'Resend in 60 s' })).toBeTruthy();
    expect(disabled(resend())).toBe(true);
  });

  it('opens with the wait the server named when the code went out moments ago', async () => {
    await renderWithProviders(<ConfirmEmailScreen from="menu" screens={1} wait={42} />);
    expect(screen.getByRole('button', { name: 'Resend in 42 s' })).toBeTruthy();
  });

  it('in portrait: VERIFY EMAIL, the address with Change, six boxes, VERIFY dimmed, the spam hint and RESEND CODE', async () => {
    await renderWithProviders(<ConfirmEmailScreen from="welcome" screens={2} />);
    expect(screen.getByTestId('auth-portrait')).toBeTruthy();
    expect(screen.getByText('◆ VERIFY EMAIL')).toBeTruthy();
    expect(screen.getByRole('header', { name: 'Confirm email' })).toBeTruthy();
    expect(screen.getByText('viper1@ridgeline.team')).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Change' })).toBeTruthy();
    expect(screen.getByText('CODE')).toBeTruthy();
    expect(screen.getByTestId('code-box-5', { includeHiddenElements: true })).toBeTruthy();
    expect(disabled(verify())).toBe(true);
    expect(screen.getByText("Didn't get it?", { exact: false })).toBeTruthy();
    expect(screen.getByText('Check your spam folder.', { exact: false })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Resend in 60 s' })).toBeTruthy();
  });

  it('in landscape: the title and address on the left, the code and buttons on the right', async () => {
    Object.assign(mockDims, { width: 844, height: 390 });
    await renderWithProviders(<ConfirmEmailScreen from="welcome" screens={2} />);
    expect(screen.getByTestId('auth-landscape')).toBeTruthy();
    expect(screen.getByText('viper1@ridgeline.team')).toBeTruthy();
    expect(screen.getByTestId('code-box-0', { includeHiddenElements: true })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Resend in 60 s' })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Verify' })).toBeTruthy();
  });

  it('VERIFY wakes at six digits', async () => {
    await renderWithProviders(<ConfirmEmailScreen from="welcome" screens={2} />);
    await fireEvent.changeText(code(), '48123');
    expect(disabled(verify())).toBe(true);
    await fireEvent.changeText(code(), '481234');
    expect(disabled(verify())).toBe(false);
  });

  it('from the welcome, a good code confirms, replaces the tokens and leads to the missions', async () => {
    fetchMock.mockResolvedValue(json(200, CONFIRMED));
    await renderWithProviders(<ConfirmEmailScreen from="welcome" screens={2} />);
    await fireEvent.changeText(code(), '481234');
    await fireEvent.press(verify());
    await waitFor(() => expect(mockRouter.replace).toHaveBeenCalledWith('/'));
    const req = calls()[0];
    expect(req.url).toBe('http://api.test/api/v1/auth/confirm-email/');
    expect(req.headers.get('Authorization')).toBe('Bearer access-1');
    expect(await req.json()).toEqual({ code: '481234' });
    expect(useAccount.getState().user?.email_confirmed).toBe(true);
    expect((await loadTokens())?.access).toBe('access-2');
    expect(reconcileCallsign).toHaveBeenCalledWith(CONFIRMED.user, { quiet: false });
    expect(mockRouter.dismiss).toHaveBeenCalledWith(1);
  });

  it('from the menu, a good code closes the menu and Sign in and opens Account', async () => {
    fetchMock.mockResolvedValue(json(200, CONFIRMED));
    useMenu.getState().openMenu('app.root', {});
    await renderWithProviders(<ConfirmEmailScreen from="menu" screens={2} />);
    await fireEvent.changeText(code(), '481234');
    await fireEvent.press(verify());
    await waitFor(() => expect(mockRouter.push).toHaveBeenCalledWith('/account'));
    expect(mockRouter.dismiss).toHaveBeenCalledWith(2);
    expect(useMenu.getState().stack).toEqual([]);
  });

  it('opened from Account itself, a good code just returns to it', async () => {
    fetchMock.mockResolvedValue(json(200, CONFIRMED));
    await renderWithProviders(<ConfirmEmailScreen from="menu" screens={1} />);
    await fireEvent.changeText(code(), '481234');
    await fireEvent.press(verify());
    await waitFor(() => expect(mockRouter.dismiss).toHaveBeenCalledWith(1));
    expect(mockRouter.push).not.toHaveBeenCalled();
  });

  it('a wrong code says so and clears the boxes', async () => {
    fetchMock.mockResolvedValue(json(400, { code: 'invalid_code', detail: 'Invalid code.' }));
    await renderWithProviders(<ConfirmEmailScreen from="welcome" screens={2} />);
    await fireEvent.changeText(code(), '000000');
    await fireEvent.press(verify());
    expect(await screen.findByText("That code didn't work.")).toBeTruthy();
    expect(code().props.value).toBe('');
    expect(useAccount.getState().user?.email_confirmed).toBe(false);
    expect(mockRouter.replace).not.toHaveBeenCalled();
  });

  it('with no connection, says so and keeps the code', async () => {
    fetchMock.mockRejectedValue(new TypeError('Network request failed'));
    await renderWithProviders(<ConfirmEmailScreen from="welcome" screens={2} />);
    await fireEvent.changeText(code(), '481234');
    await fireEvent.press(verify());
    expect(await screen.findByText(NO_CONNECTION)).toBeTruthy();
    expect(code().props.value).toBe('481234');
  });

  it('RESEND CODE sends a new one (a 204), then counts down 60 s', async () => {
    fetchMock.mockResolvedValue(new Response(null, { status: 204 }));
    await renderWithProviders(<ConfirmEmailScreen from="welcome" screens={2} wait={0} />);
    await fireEvent.press(resend());
    await waitFor(() => expect(screen.getByRole('button', { name: 'Resend in 60 s' })).toBeTruthy());
    expect(calls()[0].url).toBe('http://api.test/api/v1/auth/confirm-email/resend/');
    expect(calls()[0].method).toBe('POST');
    expect(disabled(resend())).toBe(true);
    await act(async () => {
      jest.advanceTimersByTime(1000);
    });
    expect(screen.getByRole('button', { name: 'Resend in 59 s' })).toBeTruthy();
    await act(async () => {
      jest.advanceTimersByTime(59_000);
    });
    expect(screen.getByRole('button', { name: 'Resend code' })).toBeTruthy();
    expect(disabled(resend())).toBe(false);
  });

  it('a 429 counts down the wait it names', async () => {
    fetchMock.mockResolvedValue(json(429, { code: 'throttled', detail: 'Too many.', data: { retry_after: 30 } }));
    await renderWithProviders(<ConfirmEmailScreen from="welcome" screens={2} wait={0} />);
    await fireEvent.press(resend());
    await waitFor(() => expect(screen.getByRole('button', { name: 'Resend in 30 s' })).toBeTruthy());
    expect(disabled(resend())).toBe(true);
  });

  it('a resend with no connection says so and can be tried again', async () => {
    fetchMock.mockRejectedValue(new TypeError('Network request failed'));
    await renderWithProviders(<ConfirmEmailScreen from="welcome" screens={2} wait={0} />);
    await fireEvent.press(resend());
    expect(await screen.findByText(NO_CONNECTION)).toBeTruthy();
    expect(disabled(resend())).toBe(false);
  });

  it('Change opens an email field; SEND CODE posts it and the new address shows', async () => {
    fetchMock.mockResolvedValue(json(200, { ...USER, email: 'viper2@ridgeline.team' }));
    await renderWithProviders(<ConfirmEmailScreen from="welcome" screens={2} />);
    await fireEvent.press(screen.getByRole('button', { name: 'Change' }));
    const field = screen.getByLabelText('New email');
    expect(field.props).toMatchObject({ textContentType: 'emailAddress', autoComplete: 'email', keyboardType: 'email-address' });
    await fireEvent.changeText(field, ' viper2@ridgeline.team ');
    await fireEvent.press(screen.getByRole('button', { name: 'Send code' }));
    await waitFor(() => expect(screen.getByText('viper2@ridgeline.team')).toBeTruthy());
    const req = calls()[0];
    expect(req.url).toBe('http://api.test/api/v1/auth/change-email/');
    expect(await req.json()).toEqual({ email: 'viper2@ridgeline.team' });
    expect(useAccount.getState().user?.email).toBe('viper2@ridgeline.team');
    expect(screen.queryByLabelText('New email')).toBeNull();
    expect(screen.getByLabelText('Code')).toBeTruthy();
    // A new code was just sent: resending waits.
    expect(screen.getByRole('button', { name: 'Resend in 60 s' })).toBeTruthy();
  });

  it('Change: an address that belongs to another account says so under the field', async () => {
    fetchMock.mockResolvedValue(json(400, { code: 'email_taken', detail: 'Taken.', fields: { email: ['An account with this email already exists.'] } }));
    await renderWithProviders(<ConfirmEmailScreen from="welcome" screens={2} />);
    await fireEvent.press(screen.getByRole('button', { name: 'Change' }));
    await fireEvent.changeText(screen.getByLabelText('New email'), 'taken@ridgeline.team');
    await fireEvent.press(screen.getByRole('button', { name: 'Send code' }));
    expect(await screen.findByText('An account with this email already exists.')).toBeTruthy();
    expect(useAccount.getState().user?.email).toBe('viper1@ridgeline.team');
  });

  it('Change: with no connection says so; Cancel returns to the code', async () => {
    fetchMock.mockRejectedValue(new TypeError('Network request failed'));
    await renderWithProviders(<ConfirmEmailScreen from="welcome" screens={2} />);
    await fireEvent.press(screen.getByRole('button', { name: 'Change' }));
    await fireEvent.changeText(screen.getByLabelText('New email'), 'viper2@ridgeline.team');
    await fireEvent.press(screen.getByRole('button', { name: 'Send code' }));
    expect(await screen.findByText(NO_CONNECTION)).toBeTruthy();
    await fireEvent.press(screen.getByRole('button', { name: 'Cancel' }));
    expect(screen.getByLabelText('Code')).toBeTruthy();
  });

  it('back leaves, still signed in and unconfirmed (the missions from the welcome)', async () => {
    await renderWithProviders(<ConfirmEmailScreen from="welcome" screens={2} />);
    await fireEvent.press(screen.getByRole('button', { name: 'Back' }));
    expect(mockRouter.replace).toHaveBeenCalledWith('/');
    expect(mockRouter.dismiss).toHaveBeenCalledWith(1);
    expect(useAccount.getState().user).toEqual(USER);
    expect((await loadTokens())?.access).toBe('access-1');
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('back from the menu closes the menu and the account screens, on to Account', async () => {
    useMenu.getState().openMenu('app.root', {});
    await renderWithProviders(<ConfirmEmailScreen from="menu" screens={2} />);
    await fireEvent.press(screen.getByRole('button', { name: 'Back' }));
    expect(mockRouter.dismiss).toHaveBeenCalledWith(2);
    expect(mockRouter.push).toHaveBeenCalledWith('/account');
    expect(useAccount.getState().user).toEqual(USER);
  });

  it('after a switch, leaving from the menu ends on the list', async () => {
    // Create account switched to this account's own file: the mission map under the account screens is gone.
    useMenu.getState().openMenu('app.root', {});
    await renderWithProviders(<ConfirmEmailScreen from="menu" screens={2} switched />);
    await fireEvent.press(screen.getByRole('button', { name: 'Back' }));
    expect(mockRouter.dismissAll).toHaveBeenCalledTimes(1);
    expect(mockRouter.dismiss).not.toHaveBeenCalled();
    expect(mockRouter.push).toHaveBeenCalledWith('/account');
    expect(mockRouter.dismissAll.mock.invocationCallOrder[0]).toBeLessThan(mockRouter.push.mock.invocationCallOrder[0]);
    expect(useMenu.getState().stack).toEqual([]);
  });

  it('after a switch, a good code from the menu also ends on the list', async () => {
    fetchMock.mockResolvedValueOnce(json(200, CONFIRMED));
    await renderWithProviders(<ConfirmEmailScreen from="menu" screens={2} switched />);
    await fireEvent.changeText(code(), '482913');
    await fireEvent.press(verify());
    await waitFor(() => expect(mockRouter.dismissAll).toHaveBeenCalledTimes(1));
    expect(mockRouter.dismiss).not.toHaveBeenCalled();
    expect(mockRouter.push).toHaveBeenCalledWith('/account');
  });

  it('Android\'s back button leaves the same way the arrow does', async () => {
    useMenu.getState().openMenu('app.root', {});
    const add = jest.spyOn(BackHandler, 'addEventListener').mockReturnValue({ remove: jest.fn() });
    await renderWithProviders(<ConfirmEmailScreen from="menu" screens={2} />);
    const press = add.mock.calls.find(([name]) => name === 'hardwareBackPress')![1];
    expect((press as () => boolean)()).toBe(true);
    expect(mockRouter.dismiss).toHaveBeenCalledWith(2);
    expect(mockRouter.push).toHaveBeenCalledWith('/account');
    expect(useMenu.getState().stack).toEqual([]);
  });

  it('when Confirm is not focused, Android\'s back is not handled by it', async () => {
    mockFocus.focused = false;
    const add = jest.spyOn(BackHandler, 'addEventListener').mockReturnValue({ remove: jest.fn() });
    await renderWithProviders(<ConfirmEmailScreen from="menu" screens={2} />);
    expect(add.mock.calls.filter(([name]) => name === 'hardwareBackPress')).toHaveLength(0);
  });
});
