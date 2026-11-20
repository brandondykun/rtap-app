import { act, fireEvent, screen, waitFor } from '@testing-library/react-native';
import * as Clipboard from 'expo-clipboard';

import { createMission } from '@/features/missions/commands';
import { findMission } from '@/features/missions/repository';
import { NO_CONNECTION } from '@/lib/api/errors';
import type { components } from '@/lib/api/schema';
import { loadTokens, saveTokens } from '@/lib/api/tokens';
import { CALLSIGN_RULE } from '@/lib/identity/callsign';
import { makeTestContext } from '@/lib/db/test-database';
import { DEFAULT_ACCOUNT, useAccount } from '@/stores/account';
import { useMenu } from '@/stores/menu';
import { useToast } from '@/stores/toast';
import { DEFAULT_PROFILE, useProfile } from '@/stores/profile';
import { renderWithProviders } from '@/test-utils/render';

import { AccountScreen } from './AccountScreen';
import { saveCallsign } from './callsign-sync';

const mockRouter = { push: jest.fn(), replace: jest.fn(), back: jest.fn(), dismiss: jest.fn() };
jest.mock('expo-router', () => ({
  useRouter: () => mockRouter,
  get router() {
    return mockRouter;
  },
}));
jest.mock('expo-clipboard', () => ({ setStringAsync: jest.fn(async () => true) }));
// The stub behaves as the profile's own save; spied on to prove the screen goes through it.
jest.mock('./callsign-sync', () => {
  const actual = jest.requireActual('./callsign-sync');
  return { ...actual, saveCallsign: jest.fn(actual.saveCallsign) };
});

const mockDims = { width: 390, height: 844, scale: 3, fontScale: 1 };
jest.mock('react-native/Libraries/Utilities/useWindowDimensions', () => ({ __esModule: true, default: () => mockDims }));

const secureStore = jest.requireMock('expo-secure-store') as { __store: Map<string, string> };

const USER: components['schemas']['User'] = {
  id: '6f1c1f9e-6b3c-4c8e-9f27-2d6f0c0a1b2c',
  email: 'viper1@ridgeline.team',
  email_confirmed: true,
  public_id: 'VPR123',
  preferred_callsign: 'VIPER 1',
  date_joined: '2026-11-19T00:00:00Z',
};
const tokens = (n: number) => ({
  access: `access-${n}`,
  refresh: `refresh-${n}`,
  access_expires_at: new Date(Date.now() + 15 * 60_000).toISOString(),
  refresh_expires_at: new Date(Date.now() + 30 * 24 * 3600_000).toISOString(),
});

const fetchMock = jest.fn();
const json = (status: number, body: unknown) => new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });
const calls = () => fetchMock.mock.calls.map((c) => c[0] as Request);
const offline = () => Promise.reject(new TypeError('Network request failed'));

beforeEach(async () => {
  secureStore.__store.clear();
  fetchMock.mockReset();
  // By default the server answers GET me/ with the stored user.
  fetchMock.mockImplementation(async () => json(200, USER));
  globalThis.fetch = fetchMock as unknown as typeof fetch;
  useAccount.setState({ ...DEFAULT_ACCOUNT, user: USER, accountsNote: 'show' });
  useProfile.setState({ ...DEFAULT_PROFILE, callsign: 'VIPER 1' });
  await saveTokens(tokens(1));
  useMenu.getState().closeMenu();
  useToast.setState({ toast: null });
  for (const fn of Object.values(mockRouter)) fn.mockClear();
  jest.mocked(saveCallsign).mockClear();
  Object.assign(mockDims, { width: 390, height: 844 });
});

describe('AccountScreen', () => {
  it('in portrait: the email, CONFIRMED, the public ID, callsign, No subscription and the actions', async () => {
    await renderWithProviders(<AccountScreen />);
    expect(screen.getByTestId('auth-portrait')).toBeTruthy();
    expect(screen.getByRole('header', { name: 'Account' })).toBeTruthy();
    expect(screen.getAllByText('viper1@ridgeline.team').length).toBeGreaterThan(0);
    expect(screen.getByText('CONFIRMED')).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Confirm your email' })).toBeNull();
    expect(screen.getByText('VPR123')).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Copy public ID' })).toBeTruthy();
    expect(screen.getByLabelText('Callsign').props.value).toBe('VIPER 1');
    expect(screen.getByText('No subscription')).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Change password' })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Sign out' })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Delete account' })).toBeTruthy();
    await waitFor(() => expect(calls()).toHaveLength(1));
  });

  it('in landscape: the same contents, split across the screen', async () => {
    Object.assign(mockDims, { width: 844, height: 390 });
    await renderWithProviders(<AccountScreen />);
    expect(screen.getByTestId('auth-landscape')).toBeTruthy();
    expect(screen.getByText('CONFIRMED')).toBeTruthy();
    expect(screen.getByText('VPR123')).toBeTruthy();
    expect(screen.getByText('No subscription')).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Sign out' })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Delete account' })).toBeTruthy();
    await waitFor(() => expect(calls()).toHaveLength(1));
  });

  it('opening it fetches me/ and keeps the newer user', async () => {
    fetchMock.mockImplementation(async () => json(200, { ...USER, email_confirmed: false, public_id: 'VPR999' }));
    useAccount.setState({ user: USER });
    await renderWithProviders(<AccountScreen />);
    expect(await screen.findByText('VPR999')).toBeTruthy();
    const req = calls()[0];
    expect(req.method).toBe('GET');
    expect(req.url).toBe('http://api.test/api/v1/me/');
    expect(req.headers.get('Authorization')).toBe('Bearer access-1');
    expect(useAccount.getState().user?.public_id).toBe('VPR999');
  });

  it('offline it shows the stored user and says nothing is wrong', async () => {
    fetchMock.mockImplementation(offline);
    await renderWithProviders(<AccountScreen />);
    await waitFor(() => expect(calls()).toHaveLength(1));
    expect(screen.getByText('VPR123')).toBeTruthy();
    expect(screen.getByText('CONFIRMED')).toBeTruthy();
    expect(screen.queryByText(NO_CONNECTION)).toBeNull();
    expect(useAccount.getState().user).toEqual(USER);
  });

  it('opening it answers the accounts note', async () => {
    await renderWithProviders(<AccountScreen />);
    expect(useAccount.getState().accountsNote).toBe('done');
  });

  it('copies the public ID', async () => {
    await renderWithProviders(<AccountScreen />);
    await fireEvent.press(screen.getByRole('button', { name: 'Copy public ID' }));
    expect(Clipboard.setStringAsync).toHaveBeenCalledWith('VPR123');
    expect(await screen.findByRole('button', { name: 'Copied' })).toBeTruthy();
  });

  describe('unconfirmed', () => {
    beforeEach(() => {
      const unconfirmed = { ...USER, email_confirmed: false };
      useAccount.setState({ user: unconfirmed });
      fetchMock.mockImplementation(async (r: Request) => (r.url.endsWith('/me/') ? json(200, unconfirmed) : new Response(null, { status: 204 })));
    });

    it('prompts to confirm the email instead of CONFIRMED', async () => {
      await renderWithProviders(<AccountScreen />);
      expect(screen.queryByText('CONFIRMED')).toBeNull();
      expect(screen.getByRole('button', { name: 'Confirm your email' })).toBeTruthy();
    });

    it('the prompt sends a code first, then opens Confirm email over Account', async () => {
      await renderWithProviders(<AccountScreen />);
      await waitFor(() => expect(calls()).toHaveLength(1));
      await fireEvent.press(screen.getByRole('button', { name: 'Confirm your email' }));
      await waitFor(() => expect(mockRouter.push).toHaveBeenCalledWith({ pathname: '/account/confirm', params: { from: 'menu', screens: '1' } }));
      const resend = calls()[1];
      expect(resend.method).toBe('POST');
      expect(resend.url).toBe('http://api.test/api/v1/auth/confirm-email/resend/');
    });

    it('a code sent moments ago (429) still opens Confirm email', async () => {
      fetchMock.mockImplementation(async (r: Request) => (r.url.endsWith('/me/') ? json(200, { ...USER, email_confirmed: false }) : json(429, { code: 'throttled', detail: 'Slow down.' })));
      await renderWithProviders(<AccountScreen />);
      await fireEvent.press(screen.getByRole('button', { name: 'Confirm your email' }));
      await waitFor(() => expect(mockRouter.push).toHaveBeenCalled());
    });

    it('with no connection, says so and stays', async () => {
      await renderWithProviders(<AccountScreen />);
      await waitFor(() => expect(calls()).toHaveLength(1));
      fetchMock.mockImplementation(offline);
      await fireEvent.press(screen.getByRole('button', { name: 'Confirm your email' }));
      expect(await screen.findByText(NO_CONNECTION)).toBeTruthy();
      expect(mockRouter.push).not.toHaveBeenCalled();
    });
  });

  describe('callsign', () => {
    it('saves an edit through saveCallsign, normalised', async () => {
      await renderWithProviders(<AccountScreen />);
      const field = screen.getByLabelText('Callsign');
      await fireEvent.changeText(field, '  viper   2 ');
      await fireEvent(field, 'blur');
      expect(saveCallsign).toHaveBeenCalledWith('  viper   2 ');
      expect(useProfile.getState().callsign).toBe('VIPER 2');
      expect(screen.getByLabelText('Callsign').props.value).toBe('VIPER 2');
    });

    it('an invalid one shows the rule and changes nothing', async () => {
      await renderWithProviders(<AccountScreen />);
      const field = screen.getByLabelText('Callsign');
      await fireEvent.changeText(field, 'VIPER_1!');
      await fireEvent(field, 'submitEditing');
      expect(screen.getByText(CALLSIGN_RULE)).toBeTruthy();
      expect(useProfile.getState().callsign).toBe('VIPER 1');
    });

    it('a slow me/ that answers after an edit reached the account does not put the old callsign back', async () => {
      let answerMe: (r: Response) => void = () => {};
      fetchMock.mockImplementation(async (r: Request) => {
        if (r.method === 'PATCH') return json(200, { ...USER, ...((await r.clone().json()) as object) });
        return new Promise<Response>((resolve) => (answerMe = resolve));
      });
      await renderWithProviders(<AccountScreen />);
      await waitFor(() => expect(calls()).toHaveLength(1));
      const field = screen.getByLabelText('Callsign');
      await fireEvent.changeText(field, 'viper 2');
      await fireEvent(field, 'blur');
      await waitFor(() => expect(useAccount.getState().user?.preferred_callsign).toBe('VIPER 2'));
      // The GET sent on opening answers now, with the account as it was before the edit.
      await act(async () => answerMe(json(200, USER)));
      await act(async () => {});
      expect(useProfile.getState().callsign).toBe('VIPER 2');
      expect(useAccount.getState().user?.preferred_callsign).toBe('VIPER 2');
      expect(useToast.getState().toast).toBeNull();
    });

    it('typed and left without finishing, it is still saved', async () => {
      await renderWithProviders(<AccountScreen />);
      await fireEvent.changeText(screen.getByLabelText('Callsign'), 'ghost 3');
      await screen.unmount();
      expect(useProfile.getState().callsign).toBe('GHOST 3');
    });
  });

  it('Change password and Delete account open their screens', async () => {
    await renderWithProviders(<AccountScreen />);
    await fireEvent.press(screen.getByRole('button', { name: 'Change password' }));
    expect(mockRouter.push).toHaveBeenCalledWith('/account/change-password');
    await fireEvent.press(screen.getByRole('button', { name: 'Delete account' }));
    expect(mockRouter.push).toHaveBeenCalledWith('/account/delete');
  });

  it('back returns to where it was opened', async () => {
    await renderWithProviders(<AccountScreen />);
    await fireEvent.press(screen.getByRole('button', { name: 'Back' }));
    expect(mockRouter.back).toHaveBeenCalledTimes(1);
  });

  it('Sign out signs out and returns to the map; local missions and the callsign stay', async () => {
    const ctx = makeTestContext();
    const m = await createMission(ctx, { name: 'Op Iron' });
    if (!m.ok) throw new Error('setup');
    useMenu.getState().openMenu('app.root', {});
    await renderWithProviders(<AccountScreen />, ctx);
    await waitFor(() => expect(calls()).toHaveLength(1));
    await fireEvent.press(screen.getByRole('button', { name: 'Sign out' }));
    await waitFor(() => expect(useAccount.getState().user).toBeNull());
    expect(await loadTokens()).toBeNull();
    expect(mockRouter.back).toHaveBeenCalledTimes(1);
    expect(useMenu.getState().stack).toEqual([]);
    expect(useProfile.getState().callsign).toBe('VIPER 1');
    expect(await findMission(ctx.db, m.value.id)).toMatchObject({ name: 'Op Iron' });
  });

  it('signed out from elsewhere (the session ended) while open, says so and offers Sign in, without navigating itself', async () => {
    await renderWithProviders(<AccountScreen />);
    await waitFor(() => expect(calls()).toHaveLength(1));
    await act(async () => useAccount.getState().sessionEnded());
    expect(screen.getByText("You're signed out.")).toBeTruthy();
    expect(mockRouter.back).not.toHaveBeenCalled();
    await fireEvent.press(screen.getByRole('button', { name: 'Sign in' }));
    expect(mockRouter.replace).toHaveBeenCalledWith('/account/sign-in?from=menu');
  });
});
