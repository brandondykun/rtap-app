import { fireEvent, screen, waitFor } from '@testing-library/react-native';
import { Linking } from 'react-native';

import type { components } from '@/lib/api/schema';
import { NO_CONNECTION } from '@/lib/api/errors';
import { loadTokens } from '@/lib/api/tokens';
import { DEFAULT_ACCOUNT, useAccount } from '@/stores/account';
import { DEFAULT_PROFILE, useProfile } from '@/stores/profile';
import { renderWithProviders } from '@/test-utils/render';

import { passwordStrength } from './password/strength';
import { deviceLabel } from './device-label';
import { PRIVACY_URL, TERMS_URL } from './links';
import { RegisterScreen } from './RegisterScreen';
import { clearRestorePassword, restorePassword } from './restore-handoff';

const mockRouter = { push: jest.fn(), replace: jest.fn(), back: jest.fn(), dismiss: jest.fn() };
jest.mock('expo-router', () => ({ useRouter: () => mockRouter, get router() { return mockRouter; } }));

const mockDims = { width: 390, height: 844, scale: 3, fontScale: 1 };
jest.mock('react-native/Libraries/Utilities/useWindowDimensions', () => ({ __esModule: true, default: () => mockDims }));

const secureStore = jest.requireMock('expo-secure-store') as { __store: Map<string, string> };

const USER: components['schemas']['User'] = {
  id: '6f1c1f9e-6b3c-4c8e-9f27-2d6f0c0a1b2c',
  email: 'viper1@ridgeline.team',
  email_confirmed: false,
  public_id: 'VPR123',
  date_joined: '2026-11-19T00:00:00Z',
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
const PASSWORD = 'plum-harbor-7731';

const fetchMock = jest.fn();
const json = (status: number, body: unknown) => new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });
/** Answers the legal fetches with these (or fails them), and register with `register`. */
function serve(register: () => Response | Promise<Response>, legal: { terms?: string | null; privacy?: string | null } = { terms: '2026-11-01', privacy: '2026-11-05' }) {
  fetchMock.mockImplementation(async (req: Request) => {
    const url = new URL(req.url);
    if (url.pathname.startsWith('/api/v1/legal/')) {
      const kind = url.pathname.includes('terms') ? 'terms' : 'privacy';
      const version = legal[kind];
      if (!version) return json(404, { code: 'not_found', detail: 'None.' });
      return json(200, { kind, version, title: kind, body: '', published_at: '2026-11-01T00:00:00Z' });
    }
    return register();
  });
}
const registerCalls = () => fetchMock.mock.calls.map((c) => c[0] as Request).filter((r) => r.url.endsWith('/auth/register/'));

beforeEach(() => {
  secureStore.__store.clear();
  fetchMock.mockReset();
  globalThis.fetch = fetchMock as unknown as typeof fetch;
  useAccount.setState(DEFAULT_ACCOUNT);
  useProfile.setState(DEFAULT_PROFILE);
  for (const fn of Object.values(mockRouter)) fn.mockClear();
  clearRestorePassword();
  Object.assign(mockDims, { width: 390, height: 844 });
});
afterEach(() => jest.restoreAllMocks());

const email = () => screen.getByLabelText('Email');
const password = () => screen.getByLabelText('Password');
const confirm = () => screen.getByLabelText('Confirm password');
const agree = () => screen.getByRole('checkbox');
const create = () => screen.getByRole('button', { name: 'Create account' });

async function fillIn({ e = 'viper1@ridgeline.team', p = PASSWORD, c = PASSWORD, terms = true } = {}) {
  await fireEvent.changeText(email(), e);
  await fireEvent.changeText(password(), p);
  await fireEvent.changeText(confirm(), c);
  if (terms) await fireEvent.press(agree());
}

describe('RegisterScreen', () => {
  it('in portrait: JOIN THE TEAM, the fields, the terms line, CREATE ACCOUNT and the Sign in link', async () => {
    serve(() => json(201, AUTH));
    await renderWithProviders(<RegisterScreen from="welcome" />);
    expect(screen.getByTestId('auth-portrait')).toBeTruthy();
    expect(screen.getByText('◆ JOIN THE TEAM')).toBeTruthy();
    expect(screen.getByRole('header', { name: 'Create account' })).toBeTruthy();
    expect(screen.getByText('Set up your account and get on the map.')).toBeTruthy();
    expect(screen.getByText('EMAIL')).toBeTruthy();
    expect(screen.getByText('CONFIRM PASSWORD')).toBeTruthy();
    expect(screen.getByRole('link', { name: 'Terms' })).toBeTruthy();
    expect(screen.getByRole('link', { name: 'Privacy Policy' })).toBeTruthy();
    expect(screen.getByText('Already have an account?', { exact: false })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Sign in' })).toBeTruthy();
  });

  it('lets the phone fill emails; keeps iOS password AutoFill off its two password fields (Android still sees new passwords)', async () => {
    serve(() => json(201, AUTH));
    await renderWithProviders(<RegisterScreen from="welcome" />);
    expect(email().props).toMatchObject({ textContentType: 'emailAddress', autoComplete: 'email', keyboardType: 'email-address', autoCapitalize: 'none' });
    expect(password().props).toMatchObject({ textContentType: 'oneTimeCode', autoComplete: 'new-password', secureTextEntry: true });
    expect(confirm().props).toMatchObject({ textContentType: 'oneTimeCode', autoComplete: 'new-password', secureTextEntry: true });
  });

  it('in landscape: Sign in link on the left, the meter inside the password field with its reason under it', async () => {
    serve(() => json(201, AUTH));
    Object.assign(mockDims, { width: 844, height: 390 });
    await renderWithProviders(<RegisterScreen from="welcome" />);
    expect(screen.getByTestId('auth-landscape')).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Sign in' })).toBeTruthy();
    await fireEvent.changeText(password(), 'short');
    expect(screen.getByTestId('strength-meter')).toBeTruthy();
    expect(screen.getByText('At least 8 characters.')).toBeTruthy();
    await fireEvent.changeText(email(), 'viper1@ridgeline.team');
    await fireEvent.changeText(password(), PASSWORD);
    await fireEvent.changeText(confirm(), PASSWORD);
    expect(screen.getByText('Match')).toBeTruthy();
  });

  it('shows the meter under the password in portrait', async () => {
    serve(() => json(201, AUTH));
    await renderWithProviders(<RegisterScreen from="welcome" />);
    await fireEvent.changeText(password(), PASSWORD);
    expect(screen.getByTestId('strength-meter')).toBeTruthy();
    expect(screen.getByText(passwordStrength(PASSWORD, '').label)).toBeTruthy();
  });

  it('CREATE ACCOUNT stays off until the email, a password the server accepts, a matching confirmation and the terms are all there', async () => {
    serve(() => json(201, AUTH));
    await renderWithProviders(<RegisterScreen from="welcome" />);
    const on = () => create().props.accessibilityState.disabled === false;
    expect(on()).toBe(false);
    await fireEvent.changeText(email(), 'not an email');
    await fireEvent.changeText(password(), PASSWORD);
    await fireEvent.changeText(confirm(), PASSWORD);
    await fireEvent.press(agree());
    expect(on()).toBe(false); // the email is not one
    await fireEvent.changeText(email(), 'viper1@ridgeline.team');
    expect(on()).toBe(true);
    await fireEvent.changeText(password(), 'short');
    await fireEvent.changeText(confirm(), 'short');
    expect(on()).toBe(false); // not allowed
    await fireEvent.changeText(password(), PASSWORD);
    await fireEvent.changeText(confirm(), PASSWORD + 'x');
    expect(on()).toBe(false); // does not match
    await fireEvent.changeText(confirm(), PASSWORD);
    expect(on()).toBe(true);
    await fireEvent.press(agree());
    expect(on()).toBe(false); // terms unticked
    await fireEvent.press(create());
    expect(registerCalls()).toHaveLength(0);
  });

  it('says "Passwords match" in green once the confirmation matches', async () => {
    serve(() => json(201, AUTH));
    await renderWithProviders(<RegisterScreen from="welcome" />);
    await fireEvent.changeText(password(), PASSWORD);
    await fireEvent.changeText(confirm(), 'plum');
    expect(screen.queryByText('Passwords match')).toBeNull();
    await fireEvent.changeText(confirm(), PASSWORD);
    expect(screen.getByText('Passwords match').props.className).toContain('text-success');
  });

  it('registers with the terms accepted and the phone\'s callsign, signs in unconfirmed and opens Confirm email', async () => {
    serve(() => json(201, AUTH));
    useProfile.setState({ callsign: 'VIPER 1' });
    await renderWithProviders(<RegisterScreen from="welcome" />);
    await fillIn();
    await fireEvent.press(create());
    await waitFor(() => expect(mockRouter.replace).toHaveBeenCalledWith({ pathname: '/account/confirm', params: { from: 'welcome', screens: '2' } }));
    const req = registerCalls()[0];
    expect(req.method).toBe('POST');
    expect(await req.json()).toEqual({
      email: 'viper1@ridgeline.team',
      password: PASSWORD,
      accepted_terms: true,
      preferred_callsign: 'VIPER 1',
      device_label: deviceLabel(),
    });
    expect(useAccount.getState().user).toEqual(USER);
    expect((await loadTokens())?.access).toBe('access-1');
  });

  it('sends an empty callsign when the phone has none, and carries "menu" on to Confirm email', async () => {
    serve(() => json(201, AUTH));
    await renderWithProviders(<RegisterScreen from="menu" />);
    await fillIn({ e: ' viper1@ridgeline.team ' });
    await fireEvent.press(create());
    await waitFor(() => expect(mockRouter.replace).toHaveBeenCalledWith({ pathname: '/account/confirm', params: { from: 'menu', screens: '2' } }));
    expect(await registerCalls()[0].json()).toMatchObject({ email: 'viper1@ridgeline.team', preferred_callsign: '' });
  });

  it('an email that already has an account says so under Email and keeps what was typed', async () => {
    serve(() => json(400, { code: 'email_taken', detail: 'An account with this email already exists.', fields: { email: ['An account with this email already exists.'] } }));
    await renderWithProviders(<RegisterScreen from="welcome" />);
    await fillIn();
    await fireEvent.press(create());
    expect(await screen.findByText('An account with this email already exists.')).toBeTruthy();
    expect(email().props.value).toBe('viper1@ridgeline.team');
    expect(password().props.value).toBe(PASSWORD);
    expect(mockRouter.replace).not.toHaveBeenCalled();
  });

  it('shows email_taken under Email even when the server sent no field', async () => {
    serve(() => json(400, { code: 'email_taken', detail: 'Email taken.' }));
    await renderWithProviders(<RegisterScreen from="welcome" />);
    await fillIn();
    await fireEvent.press(create());
    expect(await screen.findByText('That email already has an account.')).toBeTruthy();
  });

  it('the server\'s password refusal shows under Password', async () => {
    serve(() => json(400, { code: 'invalid', detail: 'Check the fields.', fields: { password: ['This password is too common.'] } }));
    await renderWithProviders(<RegisterScreen from="welcome" />);
    await fillIn();
    await fireEvent.press(create());
    expect(await screen.findByText('This password is too common.')).toBeTruthy();
    expect(screen.getByText('This password is too common.').props.className).toContain('text-danger');
  });

  it('with no connection, says so under the button and keeps what was typed', async () => {
    serve(() => Promise.reject(new TypeError('Network request failed')) as unknown as Response);
    await renderWithProviders(<RegisterScreen from="welcome" />);
    await fillIn();
    await fireEvent.press(create());
    expect(await screen.findByText(NO_CONNECTION)).toBeTruthy();
    expect(password().props.value).toBe(PASSWORD);
    expect(useAccount.getState().user).toBeNull();
  });

  it('an account scheduled for deletion opens Restore over three screens, asking for that account\'s password', async () => {
    serve(() => json(403, { code: 'account_pending_deletion', detail: 'Scheduled.', data: { deletion_due_at: '2026-12-11T12:00:00Z' } }));
    await renderWithProviders(<RegisterScreen from="menu" />);
    await fillIn();
    await fireEvent.press(create());
    await waitFor(() =>
      expect(mockRouter.push).toHaveBeenCalledWith({
        pathname: '/account/restore',
        params: { email: 'viper1@ridgeline.team', from: 'menu', screens: '3', due: '2026-12-11T12:00:00Z' },
      }),
    );
    // No password goes with it: not in the params, not handed over in memory.
    expect(JSON.stringify(mockRouter.push.mock.calls)).not.toContain(PASSWORD);
    expect(restorePassword()).toBeNull();
    expect(useAccount.getState().user).toBeNull();
  });

  it('a password the server refused shows no rating until it is changed', async () => {
    serve(() => json(400, { code: 'invalid', detail: 'Check the fields.', fields: { password: ['This password is too common.'] } }));
    await renderWithProviders(<RegisterScreen from="welcome" />);
    await fillIn();
    expect(screen.getByTestId('strength-meter')).toBeTruthy();
    await fireEvent.press(create());
    expect(await screen.findByText('This password is too common.')).toBeTruthy();
    expect(screen.queryByTestId('strength-meter')).toBeNull();
    await fireEvent.changeText(password(), PASSWORD + '1');
    expect(screen.getByTestId('strength-meter')).toBeTruthy();
    expect(screen.queryByText('This password is too common.')).toBeNull();
  });

  it('a refused password stays refused: pressing again sends nothing and shows no rating; an edit brings both back', async () => {
    let answer: () => Response | Promise<Response> = () => json(400, { code: 'invalid', detail: 'Check the fields.', fields: { password: ['This password is too common.'] } });
    serve(() => answer());
    await renderWithProviders(<RegisterScreen from="welcome" />);
    await fillIn();
    await fireEvent.press(create());
    expect(await screen.findByText('This password is too common.')).toBeTruthy();
    // A retry would hang, so a rating shown while it is out would still be on screen.
    answer = () => new Promise<Response>(() => {});
    expect(create().props.accessibilityState?.disabled).toBe(true);
    await fireEvent.press(create());
    expect(registerCalls()).toHaveLength(1);
    expect(screen.queryByTestId('strength-meter')).toBeNull();
    // Typing it again exactly is still the refused password.
    await fireEvent.changeText(password(), PASSWORD + '1');
    await fireEvent.changeText(password(), PASSWORD);
    expect(screen.queryByTestId('strength-meter')).toBeNull();
    expect(create().props.accessibilityState?.disabled).toBe(true);
    await fireEvent.changeText(password(), PASSWORD + '1');
    await fireEvent.changeText(confirm(), PASSWORD + '1');
    expect(screen.getByTestId('strength-meter')).toBeTruthy();
    expect(create().props.accessibilityState?.disabled).toBe(false);
  });

  it('Terms and Privacy Policy open the website\'s pages', async () => {
    serve(() => json(201, AUTH));
    const open = jest.spyOn(Linking, 'openURL').mockResolvedValue(true);
    await renderWithProviders(<RegisterScreen from="welcome" />);
    await fireEvent.press(screen.getByRole('link', { name: 'Terms' }));
    expect(open).toHaveBeenCalledWith(TERMS_URL);
    await fireEvent.press(screen.getByRole('link', { name: 'Privacy Policy' }));
    expect(open).toHaveBeenCalledWith(PRIVACY_URL);
    expect(TERMS_URL).toMatch(/\/terms$/);
    expect(PRIVACY_URL).toMatch(/\/privacy$/);
  });

  it('shows each document\'s "Updated" date by its link, fetched from the server', async () => {
    serve(() => json(201, AUTH));
    await renderWithProviders(<RegisterScreen from="welcome" />);
    expect(await screen.findByText('Updated 2026-11-01', { exact: false })).toBeTruthy();
    expect(screen.getByText('Updated 2026-11-05', { exact: false })).toBeTruthy();
    const urls = fetchMock.mock.calls.map((c) => (c[0] as Request).url);
    expect(urls).toContain('http://api.test/api/v1/legal/terms/');
    expect(urls).toContain('http://api.test/api/v1/legal/privacy/');
  });

  it('leaves a date out when its fetch fails, and the form still works', async () => {
    serve(() => json(201, AUTH), { terms: null, privacy: '2026-11-05' });
    await renderWithProviders(<RegisterScreen from="welcome" />);
    expect(await screen.findByText('Updated 2026-11-05', { exact: false })).toBeTruthy();
    expect(screen.queryByText('Updated 2026-11-01', { exact: false })).toBeNull();
    await fillIn();
    await fireEvent.press(create());
    await waitFor(() => expect(mockRouter.replace).toHaveBeenCalled());
  });

  it('works with the dates unreachable (offline)', async () => {
    fetchMock.mockRejectedValue(new TypeError('Network request failed'));
    await renderWithProviders(<RegisterScreen from="welcome" />);
    await fillIn();
    expect(screen.queryByText('Updated', { exact: false })).toBeNull();
    expect(create().props.accessibilityState.disabled).toBe(false);
  });

  it('Sign in goes back to Sign in, which is under it, instead of stacking another', async () => {
    serve(() => json(201, AUTH));
    await renderWithProviders(<RegisterScreen from="welcome" />);
    await fireEvent.press(screen.getByRole('button', { name: 'Sign in' }));
    expect(mockRouter.back).toHaveBeenCalled();
    expect(mockRouter.push).not.toHaveBeenCalled();
  });

  it('the back arrow goes back', async () => {
    serve(() => json(201, AUTH));
    await renderWithProviders(<RegisterScreen from="welcome" />);
    await fireEvent.press(screen.getByRole('button', { name: 'Back' }));
    expect(mockRouter.back).toHaveBeenCalled();
  });
});
