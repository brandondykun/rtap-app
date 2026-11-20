import { fireEvent, screen, waitFor } from '@testing-library/react-native';

import { NO_CONNECTION } from '@/lib/api/errors';
import type { components } from '@/lib/api/schema';
import { loadTokens, saveTokens } from '@/lib/api/tokens';
import { DEFAULT_ACCOUNT, useAccount } from '@/stores/account';
import { renderWithProviders } from '@/test-utils/render';

import { ChangePasswordScreen } from './ChangePasswordScreen';

const mockRouter = { push: jest.fn(), replace: jest.fn(), back: jest.fn(), dismiss: jest.fn() };
jest.mock('expo-router', () => ({
  useRouter: () => mockRouter,
  get router() {
    return mockRouter;
  },
}));

const mockDims = { width: 390, height: 844, scale: 3, fontScale: 1 };
jest.mock('react-native/Libraries/Utilities/useWindowDimensions', () => ({ __esModule: true, default: () => mockDims }));

const secureStore = jest.requireMock('expo-secure-store') as { __store: Map<string, string> };

const USER: components['schemas']['User'] = {
  id: '6f1c1f9e-6b3c-4c8e-9f27-2d6f0c0a1b2c',
  email: 'viper1@ridgeline.team',
  email_confirmed: true,
  public_id: 'VPR123',
  date_joined: '2026-11-19T00:00:00Z',
};
const tokens = {
  access: 'access-1',
  refresh: 'refresh-1',
  access_expires_at: new Date(Date.now() + 15 * 60_000).toISOString(),
  refresh_expires_at: new Date(Date.now() + 30 * 24 * 3600_000).toISOString(),
};

const fetchMock = jest.fn();
const json = (status: number, body: unknown) => new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });
const calls = () => fetchMock.mock.calls.map((c) => c[0] as Request);

const GOOD = 'ridge-falcon-4471';

beforeEach(async () => {
  secureStore.__store.clear();
  fetchMock.mockReset();
  globalThis.fetch = fetchMock as unknown as typeof fetch;
  useAccount.setState({ ...DEFAULT_ACCOUNT, user: USER });
  await saveTokens(tokens);
  for (const fn of Object.values(mockRouter)) fn.mockClear();
  Object.assign(mockDims, { width: 390, height: 844 });
});

const current = () => screen.getByLabelText('Current password');
const next = () => screen.getByLabelText('New password');
const update = () => screen.getByRole('button', { name: 'Update password' });
const disabled = (el: { props: { accessibilityState?: { disabled?: boolean } } }) => el.props.accessibilityState?.disabled === true;

describe('ChangePasswordScreen', () => {
  it('in portrait: ACCOUNT, the title, signed in as, both fields with Forgot?, the meter under the new one', async () => {
    await renderWithProviders(<ChangePasswordScreen />);
    expect(screen.getByTestId('auth-portrait')).toBeTruthy();
    expect(screen.getByText('◆ ACCOUNT')).toBeTruthy();
    expect(screen.getByRole('header', { name: 'Change password' })).toBeTruthy();
    expect(screen.getByText('viper1@ridgeline.team')).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Forgot?' })).toBeTruthy();
    expect(current().props.textContentType).toBe('password');
    expect(current().props.autoComplete).toBe('current-password');
    expect(next().props).toMatchObject({ textContentType: 'password', autoComplete: 'new-password' });
    expect(next().props.autoComplete).toBe('new-password');
    expect(disabled(update())).toBe(true);
    await fireEvent.changeText(next(), GOOD);
    expect(screen.getByTestId('strength-meter')).toBeTruthy();
  });

  it('in landscape: the meter sits inside the new password field, with its reason under it', async () => {
    Object.assign(mockDims, { width: 844, height: 390 });
    await renderWithProviders(<ChangePasswordScreen />);
    expect(screen.getByTestId('auth-landscape')).toBeTruthy();
    await fireEvent.changeText(next(), '12345678');
    expect(screen.getByTestId('strength-meter')).toBeTruthy();
    expect(screen.getByText("Can't be only numbers.")).toBeTruthy();
  });

  it('UPDATE PASSWORD wakes only with a current password and an allowed new one', async () => {
    await renderWithProviders(<ChangePasswordScreen />);
    await fireEvent.changeText(next(), GOOD);
    expect(disabled(update())).toBe(true);
    await fireEvent.changeText(current(), 'old-password-1');
    expect(disabled(update())).toBe(false);
    await fireEvent.changeText(next(), 'short');
    expect(disabled(update())).toBe(true);
  });

  it('posts both passwords and says it worked; Done returns to Account, still signed in', async () => {
    fetchMock.mockResolvedValue(new Response(null, { status: 204 }));
    await renderWithProviders(<ChangePasswordScreen />);
    await fireEvent.changeText(current(), 'old-password-1');
    await fireEvent.changeText(next(), GOOD);
    await fireEvent.press(update());
    expect(await screen.findByText(/Password changed/)).toBeTruthy();
    const req = calls()[0];
    expect(req.method).toBe('POST');
    expect(req.url).toBe('http://api.test/api/v1/me/change-password/');
    expect(req.headers.get('Authorization')).toBe('Bearer access-1');
    expect(await req.json()).toEqual({ current_password: 'old-password-1', new_password: GOOD });
    expect(useAccount.getState().user).toEqual(USER);
    expect((await loadTokens())?.access).toBe('access-1');
    await fireEvent.press(screen.getByRole('button', { name: 'Done' }));
    expect(mockRouter.back).toHaveBeenCalledTimes(1);
  });

  it('a wrong current password says so under that field', async () => {
    fetchMock.mockResolvedValue(json(400, { code: 'invalid', detail: 'Invalid input.', fields: { current_password: ['Incorrect password.'] } }));
    await renderWithProviders(<ChangePasswordScreen />);
    await fireEvent.changeText(current(), 'not-it-at-all');
    await fireEvent.changeText(next(), GOOD);
    await fireEvent.press(update());
    expect(await screen.findByText('Incorrect password.')).toBeTruthy();
    expect(current().props.value).toBe('not-it-at-all');
  });

  it('a new password the server refuses shows its reason and no rating until it is changed', async () => {
    fetchMock.mockResolvedValue(json(400, { code: 'invalid', detail: 'Invalid input.', fields: { new_password: ['This password is too common.'] } }));
    await renderWithProviders(<ChangePasswordScreen />);
    await fireEvent.changeText(current(), 'old-password-1');
    await fireEvent.changeText(next(), GOOD);
    await fireEvent.press(update());
    expect(await screen.findByText('This password is too common.')).toBeTruthy();
    expect(screen.queryByTestId('strength-meter')).toBeNull();
    await fireEvent.changeText(next(), `${GOOD}x`);
    expect(screen.getByTestId('strength-meter')).toBeTruthy();
  });

  it('a refused new password stays refused: pressing again sends nothing and shows no rating; an edit brings both back', async () => {
    fetchMock.mockResolvedValueOnce(json(400, { code: 'invalid', detail: 'Invalid input.', fields: { new_password: ['This password is too common.'] } }));
    // A retry would hang, so a rating shown while it is out would still be on screen.
    fetchMock.mockImplementation(() => new Promise(() => {}));
    await renderWithProviders(<ChangePasswordScreen />);
    await fireEvent.changeText(current(), 'old-password-1');
    await fireEvent.changeText(next(), GOOD);
    await fireEvent.press(update());
    expect(await screen.findByText('This password is too common.')).toBeTruthy();
    expect(disabled(update())).toBe(true);
    await fireEvent.press(update());
    expect(calls()).toHaveLength(1);
    expect(screen.queryByTestId('strength-meter')).toBeNull();
    await fireEvent.changeText(next(), `${GOOD}x`);
    await fireEvent.changeText(next(), GOOD);
    expect(screen.queryByTestId('strength-meter')).toBeNull();
    expect(disabled(update())).toBe(true);
    await fireEvent.changeText(next(), `${GOOD}x`);
    expect(screen.getByTestId('strength-meter')).toBeTruthy();
    expect(disabled(update())).toBe(false);
  });

  it('with no connection, says so and keeps what was typed', async () => {
    fetchMock.mockRejectedValue(new TypeError('Network request failed'));
    await renderWithProviders(<ChangePasswordScreen />);
    await fireEvent.changeText(current(), 'old-password-1');
    await fireEvent.changeText(next(), GOOD);
    await fireEvent.press(update());
    expect(await screen.findByText(NO_CONNECTION)).toBeTruthy();
    expect(current().props.value).toBe('old-password-1');
    expect(next().props.value).toBe(GOOD);
  });

  it('Forgot? opens the reset with the address, over Account (so a reset returns to it)', async () => {
    await renderWithProviders(<ChangePasswordScreen />);
    await fireEvent.press(screen.getByRole('button', { name: 'Forgot?' }));
    expect(mockRouter.push).toHaveBeenCalledWith({ pathname: '/account/forgot', params: { email: 'viper1@ridgeline.team', from: 'menu', screens: '2' } });
  });

  it('back returns to Account', async () => {
    await renderWithProviders(<ChangePasswordScreen />);
    await fireEvent.press(screen.getByRole('button', { name: 'Back' }));
    await waitFor(() => expect(mockRouter.back).toHaveBeenCalledTimes(1));
  });
});
