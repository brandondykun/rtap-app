import { act, fireEvent, screen, waitFor, within } from '@testing-library/react-native';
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

import { AccountScreen, PROFILE_NOTE } from './AccountScreen';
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
  needs_terms: false,
  public_id: 'VPR123',
  preferred_callsign: 'VIPER 1',
  date_joined: '2026-11-19T00:00:00Z',
  subscription: null, subscription_ended_at: null, op_passes: [], live_locations: false, max_hosted_missions: 100,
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
  it('in portrait: ACCOUNT across the top; Profile (callsign, name and rank, ID, note), Sign-in & plan, then Sign out and Delete', async () => {
    await renderWithProviders(<AccountScreen />);
    expect(screen.getByTestId('account-portrait')).toBeTruthy();
    expect(screen.getByRole('header', { name: 'Account' })).toBeTruthy();
    expect(screen.queryByText('◆ SIGNED IN')).toBeNull();
    expect(screen.queryByText('RTAP')).toBeNull();
    expect(screen.getByRole('header', { name: 'Profile' })).toBeTruthy();
    expect(screen.getByRole('header', { name: 'Sign-in & plan' })).toBeTruthy();
    const profile = screen.getByTestId('profile-card');
    expect(within(profile).getByText('VIPER 1')).toBeTruthy();
    // The avatar: initials, with the plan's badge (none on Free).
    expect(within(profile).getByText('V1')).toBeTruthy();
    expect(within(profile).getByRole('button', { name: 'Edit callsign' })).toBeTruthy();
    expect(within(profile).getByText('VPR123')).toBeTruthy();
    expect(within(profile).getByRole('button', { name: 'Copy public ID' })).toBeTruthy();
    expect(within(profile).getByText(PROFILE_NOTE)).toBeTruthy();
    const details = screen.getByTestId('account-details');
    expect(within(details).getByText('viper1@ridgeline.team')).toBeTruthy();
    expect(within(details).getByText('CONFIRMED')).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Confirm email' })).toBeNull();
    expect(within(details).getByText('Free')).toBeTruthy();
    expect(within(details).getByRole('button', { name: 'Change password' })).toBeTruthy();
    const actions = screen.getByTestId('account-actions');
    expect(within(actions).getByRole('button', { name: 'Sign out' })).toBeTruthy();
    expect(within(actions).getByText('Your maps stay on this device when you sign out.')).toBeTruthy();
    expect(within(actions).getByRole('button', { name: 'Delete account' })).toBeTruthy();
    await waitFor(() => expect(calls()).toHaveLength(1));
  });

  it('the plan row opens Plans', async () => {
    await renderWithProviders(<AccountScreen />);
    await fireEvent.press(screen.getByRole('button', { name: 'Plan: Free. See plans' }));
    expect(mockRouter.push).toHaveBeenCalledWith('/plans');
  });

  it('the avatar shows an amber star for a subscription, as on Missions', async () => {
    const withSub = { ...USER, subscription: { plan: 'squad' as const, source: 'admin' as const, expires_at: null, seats: 9, period: null } };
    useAccount.setState({ user: withSub });
    fetchMock.mockImplementation(async () => json(200, withSub));
    await renderWithProviders(<AccountScreen />);
    expect(within(screen.getByTestId('profile-card')).getByTestId('account-badge-subscription')).toBeTruthy();
  });

  it.each([false, true])('My code opens in its sheet from the QR button at the top right, as on Team (landscape: %p)', async (landscape) => {
    if (landscape) Object.assign(mockDims, { width: 844, height: 390 });
    await renderWithProviders(<AccountScreen />);
    expect(screen.queryByTestId('my-code-qr')).toBeNull();
    await fireEvent.press(within(screen.getByTestId('auth-top')).getByRole('button', { name: 'Show my code' }));
    expect(mockRouter.push).toHaveBeenCalledWith('/account/code');
  });

  it('shows Team and when the subscription ends', async () => {
    const expires = new Date(2099, 11, 7, 14, 5);
    const withSub = { ...USER, subscription: { plan: 'battalion' as const, source: 'admin' as const, expires_at: expires.toISOString(), seats: 300, period: null } };
    useAccount.setState({ user: withSub });
    fetchMock.mockImplementation(async () => json(200, withSub));
    await renderWithProviders(<AccountScreen />);
    const details = screen.getByTestId('account-details');
    expect(within(details).getByText('Battalion · 300 members')).toBeTruthy();
    expect(within(details).getByText('Active until 7 Dec 2099, 14:05')).toBeTruthy();
    await waitFor(() => expect(calls()).toHaveLength(1));
  });

  it('lists the Op Passes in use, with the mission and when they expire, then the unused ones; not used-up ones', async () => {
    const ctx = makeTestContext();
    const m = await createMission(ctx, { name: 'Op Viper' });
    if (!m.ok) throw new Error('mission');
    const pass = (id: string, mission: string | null, expires: Date | null, created = new Date(2026, 10, 30, 9, 0)) => ({
      id,
      plan: 'squad' as const,
      source: 'test_store' as const,
      created_at: created.toISOString(),
      seats: 9,
      mission,
      expires_at: expires && expires.toISOString(),
    });
    const withPasses = {
      ...USER,
      op_passes: [
        pass('p1', null, null),
        pass('p2', m.value.id, new Date(2099, 11, 4, 14, 5)),
        pass('p3', m.value.id, new Date(2020, 0, 1)),
        pass('p4', 'gone', new Date(2099, 11, 5, 8, 0)),
      ],
    };
    useAccount.setState({ user: withPasses });
    fetchMock.mockImplementation(async () => json(200, withPasses));
    await renderWithProviders(<AccountScreen />, ctx);
    const list = screen.getByTestId('account-passes');
    expect(await within(list).findByText('In use on Op Viper. Expires 4 Dec 2099, 14:05')).toBeTruthy();
    expect(within(list).getByText('In use on a mission not on this device. Expires 5 Dec 2099, 08:00')).toBeTruthy();
    expect(within(list).getByText('Not used yet. Bought 30 Nov 2026, 09:00')).toBeTruthy();
    expect(within(list).getAllByText('Squad Op Pass')).toHaveLength(3);
  });

  it('has no Op Passes row without any', async () => {
    await renderWithProviders(<AccountScreen />);
    expect(screen.queryByTestId('account-passes')).toBeNull();
  });

  it('in landscape: Profile on the left under the top bar; Sign-in & plan, Sign out and Delete on the right', async () => {
    Object.assign(mockDims, { width: 844, height: 390 });
    await renderWithProviders(<AccountScreen />);
    expect(screen.getByTestId('account-landscape')).toBeTruthy();
    const left = screen.getByTestId('account-left');
    expect(within(left).getByRole('header', { name: 'Account' })).toBeTruthy();
    expect(within(left).getByTestId('profile-card')).toBeTruthy();
    expect(within(left).queryByTestId('account-details')).toBeNull();
    const right = screen.getByTestId('account-right-scroll');
    expect(within(right).getByText('CONFIRMED')).toBeTruthy();
    expect(within(right).getByText('Free')).toBeTruthy();
    expect(within(right).getByRole('button', { name: 'Sign out' })).toBeTruthy();
    expect(within(right).getByRole('button', { name: 'Delete account' })).toBeTruthy();
    await waitFor(() => expect(calls()).toHaveLength(1));
  });

  it('with no callsign, says Not set and still offers Edit', async () => {
    const noCallsign = { ...USER, preferred_callsign: '' };
    useAccount.setState({ user: noCallsign });
    fetchMock.mockImplementation(async () => json(200, noCallsign));
    useProfile.setState({ callsign: null });
    await renderWithProviders(<AccountScreen />);
    await waitFor(() => expect(calls()).toHaveLength(1));
    const card = screen.getByTestId('profile-card');
    expect(within(card).getByText('Not set')).toBeTruthy();
    expect(within(card).getByRole('button', { name: 'Edit callsign' })).toBeTruthy();
  });

  it('shows the name and rank line with an Edit that opens its sheet', async () => {
    const named = { ...USER, rank: 'SGT', first_name: 'John', last_name: 'Smith' };
    useAccount.setState({ user: named });
    fetchMock.mockImplementation(async () => json(200, named));
    await renderWithProviders(<AccountScreen />);
    await waitFor(() => expect(calls()).toHaveLength(1));
    const details = screen.getByTestId('profile-card');
    expect(within(details).getByText('NAME AND RANK')).toBeTruthy();
    expect(within(details).getByText('SGT John Smith')).toBeTruthy();
    await fireEvent.press(within(details).getByRole('button', { name: 'Edit name and rank' }));
    expect(mockRouter.push).toHaveBeenCalledWith('/account/name');
  });

  it('with no name or rank set, invites adding them', async () => {
    await renderWithProviders(<AccountScreen />);
    await waitFor(() => expect(calls()).toHaveLength(1));
    expect(within(screen.getByTestId('profile-card')).getByText('Add your name and rank')).toBeTruthy();
  });

  it('opening it fetches me/ and keeps the newer user', async () => {
    fetchMock.mockImplementation(async () => json(200, { ...USER, email_confirmed: false, public_id: 'VPR999' }));
    useAccount.setState({ user: USER });
    await renderWithProviders(<AccountScreen />);
    expect(await within(screen.getByTestId('profile-card')).findByText('VPR999')).toBeTruthy();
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
    expect(within(screen.getByTestId('profile-card')).getByText('VPR123')).toBeTruthy();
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

    it('offers Confirm on the email row instead of CONFIRMED', async () => {
      await renderWithProviders(<AccountScreen />);
      expect(screen.queryByText('CONFIRMED')).toBeNull();
      expect(within(screen.getByTestId('account-details')).getByRole('button', { name: 'Confirm email' })).toBeTruthy();
    });

    it('the prompt sends a code first, then opens Confirm email over Account', async () => {
      await renderWithProviders(<AccountScreen />);
      await waitFor(() => expect(calls()).toHaveLength(1));
      await fireEvent.press(screen.getByRole('button', { name: 'Confirm email' }));
      await waitFor(() => expect(mockRouter.push).toHaveBeenCalledWith({ pathname: '/account/confirm', params: { from: 'menu', screens: '1' } }));
      const resend = calls()[1];
      expect(resend.method).toBe('POST');
      expect(resend.url).toBe('http://api.test/api/v1/auth/confirm-email/resend/');
    });

    it('a code sent moments ago (429) still opens Confirm email', async () => {
      fetchMock.mockImplementation(async (r: Request) => (r.url.endsWith('/me/') ? json(200, { ...USER, email_confirmed: false }) : json(429, { code: 'throttled', detail: 'Slow down.' })));
      await renderWithProviders(<AccountScreen />);
      await fireEvent.press(screen.getByRole('button', { name: 'Confirm email' }));
      await waitFor(() => expect(mockRouter.push).toHaveBeenCalled());
    });

    it('with no connection, says so and stays', async () => {
      await renderWithProviders(<AccountScreen />);
      await waitFor(() => expect(calls()).toHaveLength(1));
      fetchMock.mockImplementation(offline);
      await fireEvent.press(screen.getByRole('button', { name: 'Confirm email' }));
      expect(await screen.findByText(NO_CONNECTION)).toBeTruthy();
      expect(mockRouter.push).not.toHaveBeenCalled();
    });
  });

  describe('callsign', () => {
    const edit = async () => {
      await fireEvent.press(screen.getByRole('button', { name: 'Edit callsign' }));
      return screen.getByLabelText('Callsign');
    };

    it('is shown, not a field, until Edit', async () => {
      await renderWithProviders(<AccountScreen />);
      expect(screen.queryByLabelText('Callsign')).toBeNull();
      const field = await edit();
      expect(field.props.value).toBe('VIPER 1');
      expect(screen.getByRole('button', { name: 'Save callsign' })).toBeTruthy();
      expect(screen.getByRole('button', { name: 'Cancel' })).toBeTruthy();
      expect(screen.queryByRole('button', { name: 'Edit callsign' })).toBeNull();
    });

    it('Save saves it through saveCallsign, normalised, and shows it in the card', async () => {
      await renderWithProviders(<AccountScreen />);
      await fireEvent.changeText(await edit(), '  viper   2 ');
      await fireEvent.press(screen.getByRole('button', { name: 'Save callsign' }));
      expect(saveCallsign).toHaveBeenCalledWith('  viper   2 ');
      expect(useProfile.getState().callsign).toBe('VIPER 2');
      expect(screen.queryByLabelText('Callsign')).toBeNull();
      expect(within(screen.getByTestId('profile-card')).getByText('VIPER 2')).toBeTruthy();
    });

    it('Done on the keyboard saves it too', async () => {
      await renderWithProviders(<AccountScreen />);
      const field = await edit();
      await fireEvent.changeText(field, 'ghost 4');
      await fireEvent(field, 'submitEditing');
      expect(useProfile.getState().callsign).toBe('GHOST 4');
      expect(screen.queryByLabelText('Callsign')).toBeNull();
    });

    it('Cancel drops the edit', async () => {
      await renderWithProviders(<AccountScreen />);
      await fireEvent.changeText(await edit(), 'ghost 5');
      await fireEvent.press(screen.getByRole('button', { name: 'Cancel' }));
      expect(saveCallsign).not.toHaveBeenCalled();
      expect(useProfile.getState().callsign).toBe('VIPER 1');
      expect(within(screen.getByTestId('profile-card')).getByText('VIPER 1')).toBeTruthy();
      // Opened again, it starts from the stored one; leaving the screen saves nothing.
      expect((await edit()).props.value).toBe('VIPER 1');
      await screen.unmount();
      expect(saveCallsign).not.toHaveBeenCalled();
    });

    it('an invalid one shows the rule, stays open and changes nothing', async () => {
      await renderWithProviders(<AccountScreen />);
      const field = await edit();
      await fireEvent.changeText(field, 'VIPER_1!');
      await fireEvent(field, 'submitEditing');
      expect(screen.getByText(CALLSIGN_RULE)).toBeTruthy();
      expect(screen.getByLabelText('Callsign')).toBeTruthy();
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
      await fireEvent.changeText(await edit(), 'viper 2');
      await fireEvent.press(screen.getByRole('button', { name: 'Save callsign' }));
      await waitFor(() => expect(useAccount.getState().user?.preferred_callsign).toBe('VIPER 2'));
      // The GET sent on opening answers now, with the account as it was before the edit.
      await act(async () => answerMe(json(200, USER)));
      await act(async () => {});
      expect(useProfile.getState().callsign).toBe('VIPER 2');
      expect(useAccount.getState().user?.preferred_callsign).toBe('VIPER 2');
      expect(useToast.getState().toast).toBeNull();
    });

    it('typed and left without Save, nothing is saved', async () => {
      await renderWithProviders(<AccountScreen />);
      await fireEvent.changeText(await edit(), 'ghost 3');
      await screen.unmount();
      expect(saveCallsign).not.toHaveBeenCalled();
      expect(useProfile.getState().callsign).toBe('VIPER 1');
    });

    it("is the app's regular field, as a mission's callsign is: an × empties it", async () => {
      await renderWithProviders(<AccountScreen />);
      const field = await edit();
      expect(field.props.className).not.toContain('text-base');
      await fireEvent.press(screen.getByRole('button', { name: 'Clear Callsign' }));
      expect(screen.getByLabelText('Callsign').props.value).toBe('');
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
