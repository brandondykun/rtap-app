import { act, fireEvent, screen, waitFor } from '@testing-library/react-native';
import { BackHandler } from 'react-native';

import type { components } from '@/lib/api/schema';
import { NO_CONNECTION } from '@/lib/api/errors';
import { loadTokens } from '@/lib/api/tokens';
import { DEFAULT_ACCOUNT, useAccount } from '@/stores/account';
import { useMenu } from '@/stores/menu';
import { renderWithProviders } from '@/test-utils/render';

import { ForgotPasswordScreen } from './ForgotPasswordScreen';

const mockRouter = { push: jest.fn(), replace: jest.fn(), back: jest.fn(), dismiss: jest.fn() };
jest.mock('expo-router', () => ({
  useRouter: () => mockRouter,
  get router() {
    return mockRouter;
  },
  useFocusEffect: (effect: () => void | (() => void)) => jest.requireActual('react').useEffect(effect, [effect]),
}));

jest.mock('./callsign-sync', () => ({ reconcileCallsign: jest.fn(async () => {}), saveCallsign: jest.fn() }));

const mockDims = { width: 390, height: 844, scale: 3, fontScale: 1 };
jest.mock('react-native/Libraries/Utilities/useWindowDimensions', () => ({ __esModule: true, default: () => mockDims }));

const secureStore = jest.requireMock('expo-secure-store') as { __store: Map<string, string> };

const AUTH: components['schemas']['AuthResponse'] = {
  user: { id: '6f1c1f9e-6b3c-4c8e-9f27-2d6f0c0a1b2c', email: 'viper1@ridgeline.team', email_confirmed: true, needs_terms: false, public_id: 'VPR123', date_joined: '2026-11-19T00:00:00Z', subscription: null, subscription_ended_at: null, op_passes: [], live_locations: false, max_hosted_missions: 100 },
  tokens: {
    access: 'access-1',
    refresh: 'refresh-1',
    access_expires_at: new Date(Date.now() + 15 * 60_000).toISOString(),
    refresh_expires_at: new Date(Date.now() + 30 * 24 * 3600_000).toISOString(),
  },
};
const PASSWORD = 'plum-harbor-7731';
const EMAIL = 'viper1@ridgeline.team';

const fetchMock = jest.fn();
const json = (status: number, body: unknown) => new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });
const calls = (suffix: string) => fetchMock.mock.calls.map((c) => c[0] as Request).filter((r) => r.url.endsWith(suffix));

beforeEach(() => {
  secureStore.__store.clear();
  fetchMock.mockReset();
  fetchMock.mockImplementation(async (req: Request) => (req.url.endsWith('/password/forgot/') ? new Response(null, { status: 204 }) : json(200, AUTH)));
  globalThis.fetch = fetchMock as unknown as typeof fetch;
  useAccount.setState(DEFAULT_ACCOUNT);
  for (const fn of Object.values(mockRouter)) fn.mockClear();
  Object.assign(mockDims, { width: 390, height: 844 });
});
afterEach(() => jest.restoreAllMocks());

const emailField = () => screen.getByLabelText('Email');
const sendCode = () => screen.getByRole('button', { name: 'Send code' });
const newPassword = () => screen.getByLabelText('New password');
const resetButton = () => screen.getByRole('button', { name: 'Reset password' });

async function toStep2(props: Partial<React.ComponentProps<typeof ForgotPasswordScreen>> = {}) {
  await renderWithProviders(<ForgotPasswordScreen email={EMAIL} from="welcome" {...props} />);
  await fireEvent.press(sendCode());
  await waitFor(() => expect(screen.getByRole('header', { name: 'Reset password' })).toBeTruthy());
}
const enterCode = (c = '481906') => fireEvent.changeText(screen.getByLabelText('Code'), c);

describe('ForgotPasswordScreen step 1', () => {
  it('asks for the email (prefilled) with the autofill hints, in portrait and landscape', async () => {
    await renderWithProviders(<ForgotPasswordScreen email={EMAIL} from="menu" />);
    expect(screen.getByTestId('auth-portrait')).toBeTruthy();
    expect(screen.getByText('◆ ACCOUNT RECOVERY')).toBeTruthy();
    expect(screen.getByRole('header', { name: 'Forgot password' })).toBeTruthy();
    expect(emailField().props).toMatchObject({ value: EMAIL, textContentType: 'emailAddress', autoComplete: 'email', keyboardType: 'email-address' });
    expect(screen.getByRole('button', { name: 'Sign in' })).toBeTruthy();
  });

  it('in landscape shows the same step', async () => {
    Object.assign(mockDims, { width: 844, height: 390 });
    await renderWithProviders(<ForgotPasswordScreen email={EMAIL} from="menu" />);
    expect(screen.getByTestId('auth-landscape')).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Send code' })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Sign in' })).toBeTruthy();
  });

  it('SEND CODE posts the email, says the same thing whatever the answer, and moves to step 2', async () => {
    await toStep2();
    expect(calls('/auth/password/forgot/')).toHaveLength(1);
    expect(await calls('/auth/password/forgot/')[0].json()).toEqual({ email: EMAIL });
    expect(screen.getByText('If that email has an account, we sent a code.')).toBeTruthy();
    expect(screen.getByText(EMAIL)).toBeTruthy();
  });

  it('needs an email', async () => {
    await renderWithProviders(<ForgotPasswordScreen from="menu" />);
    await fireEvent.press(sendCode());
    expect(screen.getByText('Enter your email.')).toBeTruthy();
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('offline: says so and stays on step 1', async () => {
    fetchMock.mockRejectedValue(new TypeError('Network request failed'));
    await renderWithProviders(<ForgotPasswordScreen email={EMAIL} from="menu" />);
    await fireEvent.press(sendCode());
    await waitFor(() => expect(screen.getByText(NO_CONNECTION)).toBeTruthy());
    expect(screen.getByRole('header', { name: 'Forgot password' })).toBeTruthy();
  });

  it('Sign in goes back to Sign in, past any screens between', async () => {
    await renderWithProviders(<ForgotPasswordScreen email={EMAIL} from="menu" screens={3} />);
    await fireEvent.press(screen.getByRole('button', { name: 'Sign in' }));
    expect(mockRouter.dismiss).toHaveBeenCalledWith(2);
  });
});

describe('ForgotPasswordScreen step 2', () => {
  it('shows the code boxes, the new password with its meter, RESET PASSWORD off until both are good', async () => {
    await toStep2();
    expect(newPassword().props).toMatchObject({ textContentType: 'newPassword', autoComplete: 'new-password', secureTextEntry: true });
    expect(resetButton().props.accessibilityState.disabled).toBe(true);
    await enterCode();
    expect(resetButton().props.accessibilityState.disabled).toBe(true);
    await fireEvent.changeText(newPassword(), PASSWORD);
    expect(screen.getByTestId('strength-meter')).toBeTruthy();
    expect(resetButton().props.accessibilityState.disabled).toBe(false);
  });

  it('a disallowed password keeps the button off', async () => {
    await toStep2();
    await enterCode();
    await fireEvent.changeText(newPassword(), 'short');
    expect(screen.getByText('At least 8 characters.')).toBeTruthy();
    expect(resetButton().props.accessibilityState.disabled).toBe(true);
  });

  it('in landscape puts the meter in the field, with the reason under it, and Resend code on the left', async () => {
    Object.assign(mockDims, { width: 844, height: 390 });
    await toStep2();
    expect(screen.getByTestId('auth-landscape')).toBeTruthy();
    await fireEvent.changeText(newPassword(), 'short');
    expect(screen.getByTestId('strength-meter')).toBeTruthy();
    expect(screen.getByText('At least 8 characters.')).toBeTruthy();
    expect(screen.getAllByRole('button', { name: /Resend/ })).toHaveLength(1);
  });

  it('resets: posts email, code and new password, signs in and closes the screens it came through', async () => {
    await toStep2({ from: 'menu', screens: 3 });
    await enterCode();
    await fireEvent.changeText(newPassword(), PASSWORD);
    await fireEvent.press(resetButton());
    await waitFor(() => expect(mockRouter.dismiss).toHaveBeenCalledWith(3));
    expect(await calls('/auth/password/reset/')[0].json()).toMatchObject({ email: EMAIL, code: '481906', new_password: PASSWORD });
    expect(useAccount.getState().user?.email).toBe(EMAIL);
    expect(await loadTokens()).toMatchObject({ access: 'access-1' });
    expect(useMenu.getState().stack).toEqual([]);
  });

  it('from the welcome it goes on to the missions', async () => {
    await toStep2({ from: 'welcome', screens: 2 });
    await enterCode();
    await fireEvent.changeText(newPassword(), PASSWORD);
    await fireEvent.press(resetButton());
    await waitFor(() => expect(mockRouter.replace).toHaveBeenCalledWith('/'));
    expect(mockRouter.dismiss).toHaveBeenCalledWith(1);
  });

  it('a wrong code says so, clears the code and keeps the password', async () => {
    await toStep2();
    fetchMock.mockImplementation(async () => json(400, { code: 'invalid_code', detail: 'Bad code.' }));
    await enterCode();
    await fireEvent.changeText(newPassword(), PASSWORD);
    await fireEvent.press(resetButton());
    await waitFor(() => expect(screen.getByText("That code didn't work.")).toBeTruthy());
    expect(newPassword().props.value).toBe(PASSWORD);
    expect(useAccount.getState().user).toBeNull();
  });

  it('a password the server refuses shows its message under the field and no rating', async () => {
    await toStep2();
    fetchMock.mockImplementation(async () => json(400, { code: 'validation_error', detail: 'Invalid.', fields: { new_password: ['This password is too common.'] } }));
    await enterCode();
    await fireEvent.changeText(newPassword(), PASSWORD);
    await fireEvent.press(resetButton());
    await waitFor(() => expect(screen.getByText('This password is too common.')).toBeTruthy());
    expect(screen.queryByTestId('strength-meter')).toBeNull();
    await fireEvent.changeText(newPassword(), PASSWORD + 'x');
    expect(screen.getByTestId('strength-meter')).toBeTruthy();
  });

  it('a refused password stays refused: pressing again sends nothing and shows no rating; an edit brings both back', async () => {
    await toStep2();
    fetchMock.mockImplementationOnce(async () => json(400, { code: 'validation_error', detail: 'Invalid.', fields: { new_password: ['This password is too common.'] } }));
    await enterCode();
    await fireEvent.changeText(newPassword(), PASSWORD);
    await fireEvent.press(resetButton());
    await waitFor(() => expect(screen.getByText('This password is too common.')).toBeTruthy());
    // A retry would hang, so a rating shown while it is out would still be on screen.
    fetchMock.mockImplementation(() => new Promise(() => {}));
    expect(resetButton().props.accessibilityState.disabled).toBe(true);
    await fireEvent.press(resetButton());
    expect(calls('/auth/password/reset/')).toHaveLength(1);
    expect(screen.queryByTestId('strength-meter')).toBeNull();
    await fireEvent.changeText(newPassword(), PASSWORD + 'x');
    await fireEvent.changeText(newPassword(), PASSWORD);
    expect(screen.queryByTestId('strength-meter')).toBeNull();
    expect(resetButton().props.accessibilityState.disabled).toBe(true);
    await fireEvent.changeText(newPassword(), PASSWORD + 'x');
    expect(screen.getByTestId('strength-meter')).toBeTruthy();
    expect(resetButton().props.accessibilityState.disabled).toBe(false);
  });

  it('offline: shows the no-connection line and keeps everything typed', async () => {
    await toStep2();
    fetchMock.mockRejectedValue(new TypeError('Network request failed'));
    await enterCode();
    await fireEvent.changeText(newPassword(), PASSWORD);
    await fireEvent.press(resetButton());
    await waitFor(() => expect(screen.getByText(NO_CONNECTION)).toBeTruthy());
    expect(newPassword().props.value).toBe(PASSWORD);
  });

  it('Resend code asks for another code, then waits', async () => {
    jest.useFakeTimers({ doNotFake: ['nextTick', 'setImmediate', 'queueMicrotask'] });
    await toStep2();
    await fireEvent.press(screen.getByRole('button', { name: /Resend in/ }));
    expect(calls('/auth/password/forgot/')).toHaveLength(1);
    await act(async () => {
      jest.advanceTimersByTime(60_000);
    });
    await fireEvent.press(screen.getByRole('button', { name: 'Resend code' }));
    await waitFor(() => expect(calls('/auth/password/forgot/')).toHaveLength(2));
    expect(screen.getByRole('button', { name: /Resend in/ })).toBeTruthy();
    jest.useRealTimers();
  });

  it('the back arrow returns to step 1 (the email kept); on step 1 it leaves', async () => {
    await toStep2();
    await fireEvent.press(screen.getByRole('button', { name: 'Back' }));
    expect(screen.getByRole('header', { name: 'Forgot password' })).toBeTruthy();
    expect(emailField().props.value).toBe(EMAIL);
    expect(mockRouter.back).not.toHaveBeenCalled();
    await fireEvent.press(screen.getByRole('button', { name: 'Back' }));
    expect(mockRouter.back).toHaveBeenCalledTimes(1);
  });

  it("Android's back does the same as the arrow", async () => {
    const add = jest.spyOn(BackHandler, 'addEventListener').mockReturnValue({ remove: jest.fn() });
    await toStep2();
    const press = add.mock.calls.filter(([name]) => name === 'hardwareBackPress')[0][1];
    await act(async () => {
      expect((press as () => boolean)()).toBe(true);
    });
    expect(screen.getByRole('header', { name: 'Forgot password' })).toBeTruthy();
  });
});
