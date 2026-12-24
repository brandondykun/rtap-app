import { act, fireEvent, screen, waitFor, within } from '@testing-library/react-native';
import { BackHandler, Linking, Text } from 'react-native';

import type { components } from '@/lib/api/schema';
import { saveTokens } from '@/lib/api/tokens';
import { DEFAULT_ACCOUNT, useAccount } from '@/stores/account';
import { useProfile } from '@/stores/profile';
import { useTerms } from '@/stores/terms';
import { useToast } from '@/stores/toast';
import { renderWithProviders } from '@/test-utils/render';

import { ACCOUNT_DELETED } from '@/features/account/DeleteAccountScreen';

import { CHANGED, EYEBROW, SUBTITLE } from './messages';
import { sendPendingAgreement } from './pending-agreement';
import { BehindTermsGate, TermsGate } from './TermsGate';
import type { LegalDoc, LegalPair } from './terms-state';

const mockRouter = { push: jest.fn(), dismiss: jest.fn() };
const mockStack: { names: string[] } = { names: ['index'] };
const mockPath = { value: '/' };
jest.mock('expo-router', () => ({
  usePathname: () => mockPath.value,
  useRouter: () => mockRouter,
  useNavigationContainerRef: () => ({ getRootState: () => ({ routes: [{ name: '__root', state: { routes: mockStack.names.map((name) => ({ name })) } }] }) }),
  get router() {
    return mockRouter;
  },
}));

const doc = (kind: LegalDoc['kind'], version: string, body = `Intro ${kind} ${version}.`): LegalDoc => ({ kind, version, title: kind === 'terms' ? 'Terms of use' : 'Privacy policy', body });
const BUNDLED: LegalPair = { terms: doc('terms', '2026-11-11', '## Training\n\nOnly for training.\n\n- No real targeting'), privacy: doc('privacy', '2026-11-11') };
const mockBundled: { value: LegalPair | null } = { value: BUNDLED };
jest.mock('./bundled-legal.json', () => ({
  __esModule: true,
  get default() {
    return mockBundled.value;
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
  subscription: null,
  subscription_ended_at: null,
  op_passes: [],
  live_locations: false,
  max_hosted_missions: 100,
};
const tokens = {
  access: 'access-1',
  refresh: 'refresh-1',
  access_expires_at: new Date(Date.now() + 15 * 60_000).toISOString(),
  refresh_expires_at: new Date(Date.now() + 30 * 24 * 3600_000).toISOString(),
};

const fetchMock = jest.fn();
const json = (status: number, body: unknown) => new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });
const AGREED_CURRENT = { terms: '2026-11-11', privacy: '2026-11-11' };
const agreeButton = () => screen.getByRole('button', { name: 'Agree' });

beforeEach(async () => {
  Object.assign(mockDims, { width: 390, height: 844 });
  secureStore.__store.clear();
  fetchMock.mockReset();
  globalThis.fetch = fetchMock as unknown as typeof fetch;
  mockBundled.value = BUNDLED;
  mockPath.value = '/';
  mockRouter.push.mockClear();
  mockRouter.dismiss.mockClear();
  mockStack.names = ['index'];
  useAccount.setState({ ...DEFAULT_ACCOUNT, user: null });
  useTerms.setState({ agreed: null, latest: null, pendingAccount: null });
  useProfile.setState({ landingSeen: false });
  await saveTokens(tokens);
});

describe('TermsGate', () => {
  it('nothing agreed and documents bundled: the gate shows the first-launch copy', async () => {
    await renderWithProviders(<TermsGate />);
    expect(screen.getByText(`◆ ${EYEBROW.first.toUpperCase()}`)).toBeTruthy();
    expect(screen.getByRole('header', { name: 'Terms and Privacy' })).toBeTruthy();
    expect(screen.getByText(SUBTITLE.first)).toBeTruthy();
    expect(screen.getByText('Terms of use')).toBeTruthy();
    expect(screen.getByText('Privacy policy')).toBeTruthy();
    expect(screen.getAllByText('Updated 2026-11-11')).toHaveLength(2);
    // Signed out: nothing to sign out of or delete.
    expect(screen.queryByRole('button', { name: 'Sign out' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Delete account' })).toBeNull();

    await fireEvent.press(agreeButton());
    await waitFor(() => expect(useTerms.getState().agreed).toEqual(AGREED_CURRENT));
    // Offline first launch: Agree needs no network.
    expect(fetchMock).not.toHaveBeenCalled();
    expect(screen.queryByRole('header', { name: 'Terms and Privacy' })).toBeNull();
  });

  it('opens a document to read, and Back returns to the list', async () => {
    await renderWithProviders(<TermsGate />);
    await fireEvent.press(screen.getByRole('button', { name: 'Terms of use' }));
    expect(screen.getByRole('header', { name: 'Terms of use' })).toBeTruthy();
    expect(screen.getByText('Training')).toBeTruthy();
    expect(screen.getByText('Only for training.')).toBeTruthy();
    expect(screen.getByText('No real targeting')).toBeTruthy();
    await fireEvent.press(screen.getByRole('button', { name: 'Back' }));
    expect(screen.getByRole('header', { name: 'Terms and Privacy' })).toBeTruthy();
  });

  it('a link in a document shows its label alone, and opens when tapped (the support address opens email)', async () => {
    mockBundled.value = { ...BUNDLED, privacy: doc('privacy', '2026-11-11', 'Questions: [support@eratas.dev](mailto:support@eratas.dev).') };
    const open = jest.spyOn(Linking, 'openURL').mockResolvedValue(true);
    await renderWithProviders(<TermsGate />);
    await fireEvent.press(screen.getByRole('button', { name: 'Privacy policy' }));
    expect(screen.queryByText(/mailto:/)).toBeNull();
    await fireEvent.press(screen.getByRole('link', { name: 'support@eratas.dev' }));
    expect(open).toHaveBeenCalledWith('mailto:support@eratas.dev');
    open.mockRestore();
  });

  it('a document slides in over the list, which stays under it, out of a screen reader\'s reach', async () => {
    await renderWithProviders(<TermsGate />);
    await fireEvent.press(screen.getByRole('button', { name: 'Terms of use' }));
    expect(screen.getByTestId('terms-reading')).toBeTruthy();
    expect(screen.queryByTestId('terms-documents')).toBeNull();
    const list = screen.getByTestId('terms-list', { includeHiddenElements: true });
    expect(list.props.importantForAccessibility).toBe('no-hide-descendants');
    expect(list.props.accessibilityElementsHidden).toBe(true);
    await fireEvent.press(screen.getByRole('button', { name: 'Back' }));
    expect(screen.getByTestId('terms-list').props.importantForAccessibility).toBe('auto');
  });

  it('device current, account needs_terms: the gate shows the account copy and Agree posts', async () => {
    useTerms.setState({ agreed: AGREED_CURRENT });
    useAccount.setState({ user: { ...USER, needs_terms: true } });
    fetchMock.mockResolvedValue(json(200, USER));
    await renderWithProviders(<TermsGate />);
    expect(screen.getByText(`◆ ${EYEBROW.account.toUpperCase()}`)).toBeTruthy();
    expect(screen.getByText(SUBTITLE.account)).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Sign out' })).toBeTruthy();

    await fireEvent.press(agreeButton());
    await waitFor(() => expect(useAccount.getState().user?.needs_terms).toBe(false));
    const req = fetchMock.mock.calls[0][0] as Request;
    expect(req.url).toMatch(/\/me\/agree-terms\/$/);
    expect(await req.json()).toEqual(AGREED_CURRENT);
    expect(screen.queryByRole('header', { name: 'Terms and Privacy' })).toBeNull();
  });

  it('a newer fetched version: the updated copy', async () => {
    useTerms.setState({ agreed: AGREED_CURRENT, latest: { ...BUNDLED, privacy: doc('privacy', '2026-12-01') } });
    await renderWithProviders(<TermsGate />);
    expect(screen.getByText(SUBTITLE.updated)).toBeTruthy();
    expect(screen.getByText('Updated 2026-12-01')).toBeTruthy();
  });

  it('offline when the account must agree: Agree still lets the app be used, and the account agreement waits', async () => {
    useTerms.setState({ agreed: AGREED_CURRENT });
    useAccount.setState({ user: { ...USER, needs_terms: true } });
    fetchMock.mockRejectedValue(new TypeError('Network request failed'));
    await renderWithProviders(<TermsGate />);
    await fireEvent.press(agreeButton());
    await waitFor(() => expect(screen.queryByTestId('terms-gate')).toBeNull());
    expect(useTerms.getState().pendingAccount).toEqual({ userId: USER.id, ...AGREED_CURRENT });
  });

  it("launched with the account behind and its agreement waiting: no gate; another account's doesn't count", async () => {
    useTerms.setState({ agreed: AGREED_CURRENT, pendingAccount: { userId: USER.id, ...AGREED_CURRENT } });
    useAccount.setState({ user: { ...USER, needs_terms: true } });
    const view = await renderWithProviders(<TermsGate />);
    expect(screen.queryByTestId('terms-gate')).toBeNull();
    await view.unmount();
    useTerms.setState({ pendingAccount: { userId: 'someone-else', ...AGREED_CURRENT } });
    await renderWithProviders(<TermsGate />);
    expect(screen.getByText(SUBTITLE.account)).toBeTruthy();
  });

  it('a waiting agreement answered 409: the gate comes back with the new text', async () => {
    useTerms.setState({ agreed: AGREED_CURRENT, pendingAccount: { userId: USER.id, ...AGREED_CURRENT } });
    useAccount.setState({ user: { ...USER, needs_terms: true } });
    fetchMock.mockImplementation(async (r: Request) => {
      if (r.url.endsWith('/me/agree-terms/')) return json(409, { code: 'terms_changed', detail: 'Changed.', data: { terms: '2026-12-20', privacy: '2026-11-11' } });
      const kind = r.url.includes('/terms/') ? 'terms' : 'privacy';
      return json(200, { ...doc(kind, kind === 'terms' ? '2026-12-20' : '2026-11-11'), published_at: '2026-12-20T00:00:00Z' });
    });
    await renderWithProviders(<TermsGate />);
    expect(screen.queryByTestId('terms-gate')).toBeNull();
    await act(() => sendPendingAgreement());
    expect(await screen.findByText('Updated 2026-12-20')).toBeTruthy();
    expect(screen.getByText(SUBTITLE.updated)).toBeTruthy();
  });

  it('never agreed on a device already in use (an update from before the Terms): the updated copy', async () => {
    useProfile.setState({ landingSeen: true });
    await renderWithProviders(<TermsGate />);
    expect(screen.getByText(SUBTITLE.updated)).toBeTruthy();
  });

  it("the account turning behind fetches the server's current text, so Agree shows and sends it", async () => {
    useTerms.setState({ agreed: AGREED_CURRENT });
    useAccount.setState({ user: USER });
    fetchMock.mockImplementation(async (r: Request) => {
      const kind = r.url.includes('/terms/') ? 'terms' : 'privacy';
      return json(200, { ...doc(kind, '2026-11-11'), published_at: '2026-11-11T00:00:00Z' });
    });
    await renderWithProviders(<TermsGate />);
    expect(fetchMock).not.toHaveBeenCalled();
    await act(async () => useAccount.getState().markNeedsTerms());
    await waitFor(() => expect(useTerms.getState().latest).not.toBeNull());
    expect(fetchMock.mock.calls.map((c) => (c[0] as Request).url).some((u) => u.includes('/legal/terms/'))).toBe(true);
  });

  it('screen readers: the gate is modal (iOS), and the app under it is hidden while it shows (Android)', async () => {
    const view = await renderWithProviders(
      <>
        <BehindTermsGate>
          <Text>Under</Text>
        </BehindTermsGate>
        <TermsGate />
      </>,
    );
    expect(screen.getByTestId('terms-gate').props.accessibilityViewIsModal).toBe(true);
    expect(screen.getByTestId('behind-terms-gate', { includeHiddenElements: true }).props.importantForAccessibility).toBe('no-hide-descendants');
    expect(screen.queryByText('Under')).toBeNull(); // out of reach of a screen reader
    await view.unmount();
    useTerms.setState({ agreed: AGREED_CURRENT });
    await renderWithProviders(
      <BehindTermsGate>
        <Text>Under</Text>
      </BehindTermsGate>,
    );
    expect(screen.getByTestId('behind-terms-gate').props.importantForAccessibility).toBe('auto');
    expect(screen.getByText('Under')).toBeTruthy();
  });

  it('nothing published anywhere: no gate', async () => {
    mockBundled.value = null;
    await renderWithProviders(<TermsGate />);
    expect(screen.queryByTestId('terms-gate')).toBeNull();
  });

  it('agreed and current: renders nothing on the first render', async () => {
    useTerms.setState({ agreed: AGREED_CURRENT });
    // Decided from the hydrated stores while rendering, not in an effect: nothing is drawn, nothing is dismissed.
    await renderWithProviders(<TermsGate />);
    expect(screen.queryByTestId('terms-gate')).toBeNull();
    expect(mockRouter.dismiss).not.toHaveBeenCalled();
  });

  it("a toast shows on the gate, over the app under it (Account deleted, the signed-out gate still up)", async () => {
    await renderWithProviders(<TermsGate />);
    await act(() => useToast.getState().show(ACCOUNT_DELETED, 'info'));
    expect(within(screen.getByTestId('terms-gate')).getByRole('alert', { name: ACCOUNT_DELETED })).toBeTruthy();
  });

  it('hidden on /account/delete', async () => {
    useAccount.setState({ user: { ...USER, needs_terms: true } });
    mockPath.value = '/account/delete';
    await renderWithProviders(<TermsGate />);
    expect(screen.queryByTestId('terms-gate')).toBeNull();
  });

  it('signed in: Sign out signs out, Delete account opens Delete', async () => {
    useTerms.setState({ agreed: AGREED_CURRENT });
    useAccount.setState({ user: { ...USER, needs_terms: true } });
    await renderWithProviders(<TermsGate />);
    await fireEvent.press(screen.getByRole('button', { name: 'Delete account' }));
    expect(mockRouter.push).toHaveBeenCalledWith({ pathname: '/account/delete', params: { screens: '1' } });
    await fireEvent.press(screen.getByRole('button', { name: 'Sign out' }));
    await waitFor(() => expect(useAccount.getState().user).toBeNull());
    // Agreed on the device and signed out: nothing more to ask.
    expect(screen.queryByRole('header', { name: 'Terms and Privacy' })).toBeNull();
  });

  it('in portrait: each document its own card, and Agree, Sign out and Delete account in order, pinned low', async () => {
    useTerms.setState({ agreed: AGREED_CURRENT });
    useAccount.setState({ user: { ...USER, needs_terms: true } });
    await renderWithProviders(<TermsGate />);
    const terms = screen.getByRole('button', { name: 'Terms of use' });
    expect(terms.props.accessibilityHint).toBe('Updated 2026-11-11');
    expect(screen.getByRole('button', { name: 'Privacy policy' }).props.accessibilityHint).toBe('Updated 2026-11-11');
    expect(screen.getByTestId('auth-form').props.className).toContain('flex-1');
    const actions = within(screen.getByTestId('terms-actions'));
    expect(actions.getAllByRole('button').map((b) => b.props.accessibilityLabel)).toEqual(['Agree', 'Sign out', 'Delete account']);
    expect(screen.queryByTestId('terms-actions-row')).toBeNull();
  });

  it('in landscape: the eyebrow and small mark on the left; Sign out beside Agree, Delete account under them', async () => {
    Object.assign(mockDims, { width: 844, height: 390 });
    useTerms.setState({ agreed: AGREED_CURRENT });
    useAccount.setState({ user: { ...USER, needs_terms: true } });
    await renderWithProviders(<TermsGate />);
    expect(screen.getByText(`◆ ${EYEBROW.account.toUpperCase()}`)).toBeTruthy();
    expect(screen.getByTestId('auth-mark-small')).toBeTruthy();
    const row = within(screen.getByTestId('terms-actions-row'));
    expect(row.getAllByRole('button').map((b) => b.props.accessibilityLabel)).toEqual(['Sign out', 'Agree']);
    expect(row.getByRole('button', { name: 'Agree' })).toHaveStyle({ flex: 1.3 });
    const actions = within(screen.getByTestId('terms-actions'));
    expect(actions.getAllByRole('button').map((b) => b.props.accessibilityLabel)).toEqual(['Sign out', 'Agree', 'Delete account']);
  });

  it('in landscape, signed out: Agree alone, full width', async () => {
    Object.assign(mockDims, { width: 844, height: 390 });
    await renderWithProviders(<TermsGate />);
    expect(screen.queryByTestId('terms-actions-row')).toBeNull();
    const actions = within(screen.getByTestId('terms-actions'));
    expect(actions.getAllByRole('button').map((b) => b.props.accessibilityLabel)).toEqual(['Agree']);
  });

  it('signed out: no Sign out button', async () => {
    useTerms.setState({ agreed: { terms: '2026-01-01', privacy: '2026-01-01' } });
    await renderWithProviders(<TermsGate />);
    expect(screen.getByText(SUBTITLE.updated)).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Sign out' })).toBeNull();
  });

  it('opening closes what is open over the missions', async () => {
    mockStack.names = ['index', 'menu', 'settings'];
    await renderWithProviders(<TermsGate />);
    expect(mockRouter.dismiss).toHaveBeenCalledWith(2);
  });

  it('opening keeps an open map, closing only what is over it', async () => {
    mockStack.names = ['index', 'missions/[missionId]', 'menu'];
    await renderWithProviders(<TermsGate />);
    expect(mockRouter.dismiss).toHaveBeenCalledWith(1);
  });

  it('nothing over the map: nothing closes', async () => {
    mockStack.names = ['index', 'missions/[missionId]'];
    await renderWithProviders(<TermsGate />);
    expect(mockRouter.dismiss).not.toHaveBeenCalled();
  });

  it('holds the Android back button while open', async () => {
    const add = jest.spyOn(BackHandler, 'addEventListener');
    await renderWithProviders(<TermsGate />);
    const handler = add.mock.calls.at(-1)?.[1];
    expect((handler as (() => boolean) | undefined)?.()).toBe(true);
    add.mockRestore();
  });

  it('changed: the new text and the CHANGED message show', async () => {
    useTerms.setState({ agreed: AGREED_CURRENT });
    useAccount.setState({ user: { ...USER, needs_terms: true } });
    fetchMock.mockImplementation(async (r: Request) => {
      if (r.url.endsWith('/me/agree-terms/')) return json(409, { code: 'terms_changed', detail: 'Changed.', data: { terms: '2026-12-20', privacy: '2026-11-11' } });
      const kind = r.url.includes('/terms/') ? 'terms' : 'privacy';
      return json(200, { ...doc(kind, kind === 'terms' ? '2026-12-20' : '2026-11-11', `New ${kind}.`), published_at: '2026-12-20T00:00:00Z' });
    });
    await renderWithProviders(<TermsGate />);
    await fireEvent.press(agreeButton());
    expect(await screen.findByText(CHANGED)).toBeTruthy();
    expect(screen.getByText('Updated 2026-12-20')).toBeTruthy();
    await fireEvent.press(screen.getByRole('button', { name: 'Terms of use' }));
    expect(screen.getByText('New terms.')).toBeTruthy();
    expect(useTerms.getState().agreed).toEqual(AGREED_CURRENT);
  });
});
