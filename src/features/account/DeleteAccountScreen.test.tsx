import { fireEvent, screen, waitFor, within } from '@testing-library/react-native';

import { createMission } from '@/features/missions/commands';
import { findMission } from '@/features/missions/repository';
import { NO_CONNECTION } from '@/lib/api/errors';
import type { components } from '@/lib/api/schema';
import { loadTokens, saveTokens } from '@/lib/api/tokens';
import { makeTestContext } from '@/lib/db/test-database';
import { DEFAULT_ACCOUNT, useAccount } from '@/stores/account';
import { useMenu } from '@/stores/menu';
import { DEFAULT_PROFILE, useProfile } from '@/stores/profile';
import { useToast } from '@/stores/toast';
import { renderWithProviders } from '@/test-utils/render';

import { DeleteAccountScreen } from './DeleteAccountScreen';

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
const json = (status: number, body: unknown) => new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });
const calls = () => fetchMock.mock.calls.map((c) => c[0] as Request);

beforeEach(async () => {
  secureStore.__store.clear();
  fetchMock.mockReset();
  globalThis.fetch = fetchMock as unknown as typeof fetch;
  useAccount.setState({ ...DEFAULT_ACCOUNT, user: USER });
  useProfile.setState({ ...DEFAULT_PROFILE, callsign: 'VIPER 1' });
  useToast.setState({ toast: null });
  await saveTokens(tokens);
  useMenu.getState().closeMenu();
  for (const fn of Object.values(mockRouter)) fn.mockClear();
  Object.assign(mockDims, { width: 390, height: 844 });
});

const password = () => screen.getByLabelText('Enter password to confirm');
const del = () => screen.getByRole('button', { name: 'Delete account' });
const disabled = (el: { props: { accessibilityState?: { disabled?: boolean } } }) => el.props.accessibilityState?.disabled === true;

describe('DeleteAccountScreen', () => {
  it('in portrait: DANGER ZONE, the address, the 30 days explained, the password, DELETE and KEEP', async () => {
    await renderWithProviders(<DeleteAccountScreen />);
    expect(screen.getByTestId('auth-portrait')).toBeTruthy();
    expect(screen.getByText('◆ DANGER ZONE')).toBeTruthy();
    // The name in the top bar (in place of RTAP), and as the page's title.
    expect(within(screen.getByTestId('auth-top')).getByText('Delete account')).toBeTruthy();
    expect(screen.getAllByRole('header', { name: 'Delete account' })).toHaveLength(2);
    expect(screen.getByText('viper1@ridgeline.team')).toBeTruthy();
    expect(screen.getByText('TODAY')).toBeTruthy();
    expect(screen.getByText(/signed out everywhere/)).toBeTruthy();
    expect(screen.getByText('NEXT 30 DAYS')).toBeTruthy();
    expect(screen.getByText(/Sign back in to restore/)).toBeTruthy();
    expect(screen.getByText('AFTER 30 DAYS')).toBeTruthy();
    expect(screen.getByText(/Maps on this device are kept/)).toBeTruthy();
    expect(password().props.textContentType).toBe('password');
    expect(password().props.autoComplete).toBe('current-password');
    expect(disabled(del())).toBe(true);
    expect(screen.getByRole('button', { name: 'Keep my account' })).toBeTruthy();
  });

  it('in landscape: the explanation on the left, the password and buttons on the right', async () => {
    Object.assign(mockDims, { width: 844, height: 390 });
    await renderWithProviders(<DeleteAccountScreen />);
    expect(screen.getByTestId('auth-landscape')).toBeTruthy();
    expect(screen.getByText('◆ DANGER ZONE')).toBeTruthy();
    expect(screen.getByText(/Maps on this device are kept/)).toBeTruthy();
    expect(password()).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Keep my account' })).toBeTruthy();
  });

  it('needs the password', async () => {
    await renderWithProviders(<DeleteAccountScreen />);
    await fireEvent.changeText(password(), 'my-password-1');
    expect(disabled(del())).toBe(false);
  });

  it('deletes: signed out, back to the map with a toast; missions and the callsign stay', async () => {
    const ctx = makeTestContext();
    const m = await createMission(ctx, { name: 'Op Iron' });
    if (!m.ok) throw new Error('setup');
    fetchMock.mockImplementation(async (r: Request) => (r.url.endsWith('/me/delete/') ? new Response(null, { status: 204 }) : new Response(null, { status: 401 })));
    useMenu.getState().openMenu('app.root', {});
    await renderWithProviders(<DeleteAccountScreen />, ctx);
    await fireEvent.changeText(password(), 'my-password-1');
    await fireEvent.press(del());
    await waitFor(() => expect(useAccount.getState().user).toBeNull());
    const req = calls()[0];
    expect(req.method).toBe('POST');
    expect(req.url).toBe('http://api.test/api/v1/me/delete/');
    expect(req.headers.get('Authorization')).toBe('Bearer access-1');
    expect(await req.json()).toEqual({ password: 'my-password-1' });
    expect(await loadTokens()).toBeNull();
    // Delete and Account close; the menu too.
    expect(mockRouter.dismiss).toHaveBeenCalledWith(2);
    expect(useMenu.getState().stack).toEqual([]);
    expect(useToast.getState().toast).toMatchObject({ kind: 'info', message: expect.stringMatching(/30 days/) });
    // Signed out, not ended: no session-ended note.
    expect(useAccount.getState().sessionEndedNotice).toBe(false);
    expect(useProfile.getState().callsign).toBe('VIPER 1');
    expect(await findMission(ctx.db, m.value.id)).toMatchObject({ name: 'Op Iron' });
  });

  it('opened from the Terms gate: deleting closes only Delete, so a map under the gate stays', async () => {
    fetchMock.mockImplementation(async (r: Request) => (r.url.endsWith('/me/delete/') ? new Response(null, { status: 204 }) : new Response(null, { status: 401 })));
    await renderWithProviders(<DeleteAccountScreen screens={1} />, makeTestContext());
    await fireEvent.changeText(password(), 'my-password-1');
    await fireEvent.press(del());
    await waitFor(() => expect(useAccount.getState().user).toBeNull());
    expect(mockRouter.dismiss).toHaveBeenCalledWith(1);
  });

  it('a wrong password says so under the field and stays signed in', async () => {
    fetchMock.mockResolvedValue(json(400, { code: 'invalid', detail: 'Invalid input.', fields: { password: ['Incorrect password.'] } }));
    await renderWithProviders(<DeleteAccountScreen />);
    await fireEvent.changeText(password(), 'not-it');
    await fireEvent.press(del());
    expect(await screen.findByText('Incorrect password.')).toBeTruthy();
    expect(useAccount.getState().user).toEqual(USER);
    expect(mockRouter.dismiss).not.toHaveBeenCalled();
  });

  it('with no connection, says so and keeps the password', async () => {
    fetchMock.mockRejectedValue(new TypeError('Network request failed'));
    await renderWithProviders(<DeleteAccountScreen />);
    await fireEvent.changeText(password(), 'my-password-1');
    await fireEvent.press(del());
    expect(await screen.findByText(NO_CONNECTION)).toBeTruthy();
    expect(password().props.value).toBe('my-password-1');
    expect(useAccount.getState().user).toEqual(USER);
  });

  it('KEEP MY ACCOUNT and back return to Account', async () => {
    await renderWithProviders(<DeleteAccountScreen />);
    await fireEvent.press(screen.getByRole('button', { name: 'Keep my account' }));
    await fireEvent.press(screen.getByRole('button', { name: 'Back' }));
    expect(mockRouter.back).toHaveBeenCalledTimes(2);
  });
});
