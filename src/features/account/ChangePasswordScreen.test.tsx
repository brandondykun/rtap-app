import { act, fireEvent, screen, waitFor, within } from '@testing-library/react-native';
import { BackHandler } from 'react-native';

import { NO_CONNECTION } from '@/lib/api/errors';
import type { components } from '@/lib/api/schema';
import { loadTokens, saveTokens } from '@/lib/api/tokens';
import { DEFAULT_ACCOUNT, useAccount } from '@/stores/account';
import { renderWithProviders } from '@/test-utils/render';

import { ChangePasswordScreen } from './ChangePasswordScreen';

const mockRouter = {
  push: jest.fn(),
  replace: jest.fn(),
  back: jest.fn(),
  dismiss: jest.fn(),
};
jest.mock('expo-router', () => ({
  useRouter: () => mockRouter,
  get router() {
    return mockRouter;
  },
  useFocusEffect: (effect: () => void | (() => void)) => jest.requireActual('react').useEffect(effect, [effect]),
}));

const mockDims = { width: 390, height: 844, scale: 3, fontScale: 1 };
jest.mock('react-native/Libraries/Utilities/useWindowDimensions', () => ({
  __esModule: true,
  default: () => mockDims,
}));

const secureStore = jest.requireMock('expo-secure-store') as {
  __store: Map<string, string>;
};

const USER: components['schemas']['User'] = {
  id: '6f1c1f9e-6b3c-4c8e-9f27-2d6f0c0a1b2c',
  email: 'viper1@ridgeline.team',
  email_confirmed: true,
  needs_terms: false,
  public_id: 'VPR123',
  date_joined: '2026-11-19T00:00:00Z',
  subscription: null, subscription_ended_at: null, op_passes: [], live_locations: false, max_hosted_missions: 100,
};
const tokens = {
  access: 'access-1',
  refresh: 'refresh-1',
  access_expires_at: new Date(Date.now() + 15 * 60_000).toISOString(),
  refresh_expires_at: new Date(Date.now() + 30 * 24 * 3600_000).toISOString(),
};

const fetchMock = jest.fn();
const json = (status: number, body: unknown) =>
  new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json' },
  });
const calls = () => fetchMock.mock.calls.map((c) => c[0] as Request);

const GOOD = 'ridge-falcon-4471';

afterEach(() => jest.restoreAllMocks());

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
const cont = () => screen.getByRole('button', { name: 'Continue' });
/** Types the current password and moves to step 2. */
const toStep2 = async (pw = 'old-password-1') => {
  await fireEvent.changeText(current(), pw);
  await fireEvent.press(cont());
  await screen.findByLabelText('New password');
};
const hardwareBack = () => {
  const add = jest.spyOn(BackHandler, 'addEventListener').mockReturnValue({ remove: jest.fn() });
  return add;
};
const disabled = (el: { props: { accessibilityState?: { disabled?: boolean } } }) => el.props.accessibilityState?.disabled === true;

describe('ChangePasswordScreen', () => {
  it('in portrait step 1: ACCOUNT, the title, signed in as, only the current password with Forgot? and Continue', async () => {
    await renderWithProviders(<ChangePasswordScreen />);
    expect(screen.getByTestId('auth-portrait')).toBeTruthy();
    expect(screen.getByText('◆ ACCOUNT')).toBeTruthy();
    // The name in the top bar (in place of RTAP), and as the page's title.
    expect(within(screen.getByTestId('auth-top')).getByText('Change password')).toBeTruthy();
    expect(screen.getAllByRole('header', { name: 'Change password' })).toHaveLength(2);
    expect(screen.getByText('viper1@ridgeline.team')).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Forgot?' })).toBeTruthy();
    expect(current().props.textContentType).toBe('password');
    expect(current().props.autoComplete).toBe('current-password');
    expect(screen.queryByLabelText('New password')).toBeNull();
    expect(screen.queryByRole('button', { name: 'Update password' })).toBeNull();
    expect(disabled(cont())).toBe(true);
  });

  it('only one secure field is on screen at a time', async () => {
    await renderWithProviders(<ChangePasswordScreen />);
    const secure = () => screen.root!.queryAll((n) => typeof n.type === 'string' && n.props.secureTextEntry === true);
    expect(secure()).toHaveLength(1);
    await toStep2();
    expect(secure()).toHaveLength(1);
    expect(screen.queryByLabelText('Current password')).toBeNull();
  });

  it('Continue wakes once something is typed and sends nothing', async () => {
    await renderWithProviders(<ChangePasswordScreen />);
    await fireEvent.changeText(current(), 'o');
    expect(disabled(cont())).toBe(false);
    await fireEvent.press(cont());
    expect(await screen.findByLabelText('New password')).toBeTruthy();
    expect(calls()).toHaveLength(0);
  });

  it('the keyboard Go key on the current password continues too, and an empty one does not', async () => {
    await renderWithProviders(<ChangePasswordScreen />);
    await fireEvent(current(), 'submitEditing');
    expect(screen.queryByLabelText('New password')).toBeNull();
    await fireEvent.changeText(current(), 'old-password-1');
    await fireEvent(current(), 'submitEditing');
    expect(await screen.findByLabelText('New password')).toBeTruthy();
    expect(calls()).toHaveLength(0);
  });

  it('step 2: the new password with its meter under it; Update wakes only for an allowed one', async () => {
    await renderWithProviders(<ChangePasswordScreen />);
    await toStep2();
    expect(next().props.textContentType).toBe('newPassword');
    expect(next().props.autoComplete).toBe('new-password');
    expect(screen.queryByRole('button', { name: 'Forgot?' })).toBeNull();
    expect(disabled(update())).toBe(true);
    await fireEvent.changeText(next(), GOOD);
    expect(screen.getByTestId('strength-meter')).toBeTruthy();
    expect(disabled(update())).toBe(false);
    await fireEvent.changeText(next(), 'short');
    expect(disabled(update())).toBe(true);
  });

  it('in landscape: the meter sits inside the new password field, with its reason under it', async () => {
    Object.assign(mockDims, { width: 844, height: 390 });
    await renderWithProviders(<ChangePasswordScreen />);
    expect(screen.getByTestId('auth-landscape')).toBeTruthy();
    await toStep2();
    await fireEvent.changeText(next(), '12345678');
    expect(screen.getByTestId('strength-meter')).toBeTruthy();
    expect(screen.getByText("Can't be only numbers.")).toBeTruthy();
  });

  it('the arrow on step 2 returns to step 1 with the current password kept; on step 1 it leaves', async () => {
    await renderWithProviders(<ChangePasswordScreen />);
    await toStep2('old-password-1');
    await fireEvent.press(screen.getByRole('button', { name: 'Back' }));
    expect(current().props.value).toBe('old-password-1');
    expect(mockRouter.back).not.toHaveBeenCalled();
    await fireEvent.press(screen.getByRole('button', { name: 'Back' }));
    await waitFor(() => expect(mockRouter.back).toHaveBeenCalledTimes(1));
  });

  it('Android back does the same: step 2 to step 1, then leaves', async () => {
    const add = hardwareBack();
    await renderWithProviders(<ChangePasswordScreen />);
    const press = async () => {
      const handlers = add.mock.calls.filter(([name]) => name === 'hardwareBackPress');
      await act(async () => {
        expect((handlers[handlers.length - 1][1] as () => boolean)()).toBe(true);
      });
    };
    await toStep2();
    await press();
    expect(screen.getByLabelText('Current password')).toBeTruthy();
    expect(mockRouter.back).not.toHaveBeenCalled();
    await press();
    expect(mockRouter.back).toHaveBeenCalledTimes(1);
  });

  it('posts both passwords and says it worked; Done returns to Account, still signed in', async () => {
    fetchMock.mockResolvedValue(new Response(null, { status: 204 }));
    await renderWithProviders(<ChangePasswordScreen />);
    await toStep2();
    await fireEvent.changeText(next(), GOOD);
    await fireEvent.press(update());
    expect(await screen.findByText(/Password changed/)).toBeTruthy();
    expect(calls()).toHaveLength(1);
    const req = calls()[0];
    expect(req.method).toBe('POST');
    expect(req.url).toBe('http://api.test/api/v1/me/change-password/');
    expect(req.headers.get('Authorization')).toBe('Bearer access-1');
    expect(await req.json()).toEqual({
      current_password: 'old-password-1',
      new_password: GOOD,
    });
    expect(useAccount.getState().user).toEqual(USER);
    expect((await loadTokens())?.access).toBe('access-1');
    await fireEvent.press(screen.getByRole('button', { name: 'Done' }));
    expect(mockRouter.back).toHaveBeenCalledTimes(1);
  });

  it('after success, back leaves in one press', async () => {
    fetchMock.mockResolvedValue(new Response(null, { status: 204 }));
    await renderWithProviders(<ChangePasswordScreen />);
    await toStep2();
    await fireEvent.changeText(next(), GOOD);
    await fireEvent.press(update());
    await screen.findByText(/Password changed/);
    await fireEvent.press(screen.getByRole('button', { name: 'Back' }));
    expect(mockRouter.back).toHaveBeenCalledTimes(1);
  });

  it('back still works while the update is out, and a late failure shows on step 1', async () => {
    let answer: (r: Response) => void = () => {};
    fetchMock.mockImplementation(() => new Promise<Response>((resolve) => (answer = resolve)));
    await renderWithProviders(<ChangePasswordScreen />);
    await toStep2();
    await fireEvent.changeText(next(), GOOD);
    await fireEvent.press(update());
    await fireEvent.press(screen.getByRole('button', { name: 'Back' }));
    expect(screen.getByLabelText('Current password')).toBeTruthy();
    expect(mockRouter.back).not.toHaveBeenCalled();
    await act(async () => answer(new Response(JSON.stringify({ code: 'server_error', detail: 'Something went wrong.' }), { status: 500, headers: { 'Content-Type': 'application/json' } })));
    await waitFor(() => expect(screen.getByRole('alert')).toBeTruthy());
  });

  it('both fields keep the keyboard up on Go (submitBehavior submit); step 1 shows Go', async () => {
    await renderWithProviders(<ChangePasswordScreen />);
    expect(current().props.submitBehavior).toBe('submit');
    expect(current().props.returnKeyType).toBe('go');
    await toStep2();
    expect(next().props.submitBehavior).toBe('submit');
  });

  it('a wrong current password returns to step 1 with the error there and the new password kept', async () => {
    fetchMock.mockResolvedValue(
      json(400, {
        code: 'invalid',
        detail: 'Invalid input.',
        fields: { current_password: ['Incorrect password.'] },
      }),
    );
    await renderWithProviders(<ChangePasswordScreen />);
    await toStep2('not-it-at-all');
    await fireEvent.changeText(next(), GOOD);
    await fireEvent.press(update());
    expect(await screen.findByText('Incorrect password.')).toBeTruthy();
    expect(current().props.value).toBe('not-it-at-all');
    expect(screen.queryByLabelText('New password')).toBeNull();
    await fireEvent.changeText(current(), 'right-one-1');
    expect(screen.queryByText('Incorrect password.')).toBeNull();
    await fireEvent.press(cont());
    expect(next().props.value).toBe(GOOD);
  });

  it('a new password the server refuses stays on step 2 with its reason and no rating until it is changed', async () => {
    fetchMock.mockResolvedValue(
      json(400, {
        code: 'invalid',
        detail: 'Invalid input.',
        fields: { new_password: ['This password is too common.'] },
      }),
    );
    await renderWithProviders(<ChangePasswordScreen />);
    await toStep2();
    await fireEvent.changeText(next(), GOOD);
    await fireEvent.press(update());
    expect(await screen.findByText('This password is too common.')).toBeTruthy();
    expect(screen.getByLabelText('New password')).toBeTruthy();
    expect(screen.queryByTestId('strength-meter')).toBeNull();
    await fireEvent.changeText(next(), `${GOOD}x`);
    expect(screen.getByTestId('strength-meter')).toBeTruthy();
  });

  it('a refused new password stays refused: pressing again sends nothing and shows no rating; an edit brings both back', async () => {
    fetchMock.mockResolvedValueOnce(
      json(400, {
        code: 'invalid',
        detail: 'Invalid input.',
        fields: { new_password: ['This password is too common.'] },
      }),
    );
    // A retry would hang, so a rating shown while it is out would still be on screen.
    fetchMock.mockImplementation(() => new Promise(() => {}));
    await renderWithProviders(<ChangePasswordScreen />);
    await toStep2();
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

  it('with no connection, says so under the button on step 2 and keeps what was typed', async () => {
    fetchMock.mockRejectedValue(new TypeError('Network request failed'));
    await renderWithProviders(<ChangePasswordScreen />);
    await toStep2();
    await fireEvent.changeText(next(), GOOD);
    await fireEvent.press(update());
    expect(await screen.findByText(NO_CONNECTION)).toBeTruthy();
    expect(next().props.value).toBe(GOOD);
    await fireEvent.press(screen.getByRole('button', { name: 'Back' }));
    expect(screen.queryByText(NO_CONNECTION)).toBeNull();
    expect(current().props.value).toBe('old-password-1');
  });

  it('Forgot? on step 1 opens the reset with the address, over Account (so a reset returns to it)', async () => {
    await renderWithProviders(<ChangePasswordScreen />);
    await fireEvent.press(screen.getByRole('button', { name: 'Forgot?' }));
    expect(mockRouter.push).toHaveBeenCalledWith({
      pathname: '/account/forgot',
      params: { email: 'viper1@ridgeline.team', from: 'menu', screens: '2' },
    });
  });

  it('back on step 1 returns to Account', async () => {
    await renderWithProviders(<ChangePasswordScreen />);
    await fireEvent.press(screen.getByRole('button', { name: 'Back' }));
    await waitFor(() => expect(mockRouter.back).toHaveBeenCalledTimes(1));
  });
});
