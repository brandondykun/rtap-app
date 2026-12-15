import { fireEvent, screen } from '@testing-library/react-native';
import * as Clipboard from 'expo-clipboard';

import type { components } from '@/lib/api/schema';
import { DEFAULT_ACCOUNT, useAccount } from '@/stores/account';
import { usePhoneAccounts } from '@/stores/phone-accounts';
import { useSettings } from '@/stores/settings';
import { renderWithProviders } from '@/test-utils/render';

import { MissionsAccountPanel } from './MissionsAccountPanel';

const mockRouter = { push: jest.fn(), replace: jest.fn(), back: jest.fn() };
jest.mock('expo-router', () => ({ useRouter: () => mockRouter }));
jest.mock('expo-clipboard', () => ({ setStringAsync: jest.fn(async () => true) }));

type User = components['schemas']['User'];
const USER: User = {
  id: 'u1',
  email: 'userone@email.com',
  email_confirmed: true,
  needs_terms: false,
  public_id: 'UQRT-9HKU',
  preferred_callsign: 'WHITE RABBIT',
  date_joined: '2026-11-20T00:00:00Z',
  subscription: null, subscription_ended_at: null, op_passes: [], live_locations: false, max_hosted_missions: 100,
};

const SUB = { plan: 'platoon', source: 'dev', expires_at: new Date(Date.now() + 86_400_000).toISOString(), seats: 30, period: null } as NonNullable<User['subscription']>;
const PASS = { mission: null, expires_at: null } as unknown as User['op_passes'][number];

const apiUrl = process.env.EXPO_PUBLIC_API_URL;

beforeEach(() => {
  useAccount.setState(DEFAULT_ACCOUNT);
  useSettings.setState({ accountCollapsed: false });
  jest.clearAllMocks();
  process.env.EXPO_PUBLIC_API_URL = apiUrl;
});
afterAll(() => {
  process.env.EXPO_PUBLIC_API_URL = apiUrl;
});

describe('MissionsAccountPanel (portrait)', () => {
  it('signed out: the NOT SIGNED IN pill at the top left, where the callsign chip goes once signed in; no RTAP', async () => {
    await renderWithProviders(<MissionsAccountPanel />);
    expect(screen.queryByText('RTAP')).toBeNull();
    // First in the top row, ☰ after it.
    expect(screen.getAllByRole('button')[0].props.accessibilityLabel).toBe('Not signed in. Hide sign in');
  });

  it('signed in: initials, callsign, email and ID; ☰ opens the app menu', async () => {
    useAccount.setState({ user: USER });
    await renderWithProviders(<MissionsAccountPanel />);
    expect(screen.getByText('WR')).toBeTruthy();
    expect(screen.getByText('WHITE RABBIT')).toBeTruthy();
    expect(screen.getByText('userone@email.com')).toBeTruthy();
    expect(screen.getByText('UQRT-9HKU')).toBeTruthy();
    // Confirmed, with no plan: no badge.
    expect(screen.queryByTestId(/^account-badge-/)).toBeNull();
    expect(screen.queryByRole('button', { name: 'Account' })).toBeNull();
    await fireEvent.press(screen.getByRole('button', { name: 'Menu' }));
    expect(mockRouter.push).toHaveBeenCalledWith('/menu');
  });

  it('signed in: the ID chip copies the public ID', async () => {
    useAccount.setState({ user: USER });
    await renderWithProviders(<MissionsAccountPanel />);
    await fireEvent.press(screen.getByRole('button', { name: 'Copy public ID' }));
    expect(Clipboard.setStringAsync).toHaveBeenCalledWith('UQRT-9HKU');
    expect(screen.getByRole('button', { name: 'Copied' })).toBeTruthy();
  });

  it('unconfirmed email: a red badge, ahead of any plan', async () => {
    useAccount.setState({ user: { ...USER, email_confirmed: false, subscription: SUB } });
    await renderWithProviders(<MissionsAccountPanel />);
    expect(screen.getByTestId('account-badge-unconfirmed').props.className).toContain('bg-danger');
    expect(screen.getByLabelText('Email not confirmed')).toBeTruthy();
  });

  it('a subscription: an amber star badge, named for its tier; it outranks an Op Pass', async () => {
    useAccount.setState({ user: { ...USER, subscription: SUB, op_passes: [PASS] } });
    await renderWithProviders(<MissionsAccountPanel />);
    expect(screen.getByTestId('account-badge-subscription').props.className).toContain('bg-accent');
    expect(screen.getByLabelText('Platoon subscription')).toBeTruthy();
  });

  it('an Op Pass and no subscription: an amber ticket badge', async () => {
    useAccount.setState({ user: { ...USER, op_passes: [PASS] } });
    await renderWithProviders(<MissionsAccountPanel />);
    expect(screen.getByTestId('account-badge-op_pass')).toBeTruthy();
    expect(screen.getByLabelText('Op Pass')).toBeTruthy();
  });

  it('a subscription or pass that has ended: no badge', async () => {
    const past = new Date(Date.now() - 60_000).toISOString();
    useAccount.setState({ user: { ...USER, subscription: { ...SUB, expires_at: past }, op_passes: [{ ...PASS, mission: 'm-1', expires_at: past }] } });
    await renderWithProviders(<MissionsAccountPanel />);
    expect(screen.queryByTestId(/^account-badge-/)).toBeNull();
  });

  it('no callsign: a person icon, and the email as the name', async () => {
    useAccount.setState({ user: { ...USER, preferred_callsign: '' } });
    await renderWithProviders(<MissionsAccountPanel />);
    expect(screen.queryByText('WR')).toBeNull();
    expect(screen.getByTestId('account-avatar-icon')).toBeTruthy();
    expect(screen.getAllByText('userone@email.com')).toHaveLength(1);
  });

  it('signed in: ⌃ folds the details into a callsign chip, remembered; the chip opens them again', async () => {
    useAccount.setState({ user: USER });
    await renderWithProviders(<MissionsAccountPanel />);
    await fireEvent.press(screen.getByRole('button', { name: 'Hide account' }));
    expect(useSettings.getState().accountCollapsed).toBe(true);
    // Folded away: out of reach of screen readers and touch.
    expect(screen.queryByText('userone@email.com')).toBeNull();
    expect(screen.queryByTestId('missions-divider')).toBeNull();
    expect(screen.queryByText('RTAP')).toBeNull();
    expect(screen.getByRole('button', { name: 'Menu' })).toBeTruthy();
    const chip = screen.getByRole('button', { name: 'WHITE RABBIT. Show account' });
    expect(chip.props.accessibilityState).toMatchObject({ expanded: false });
    // The avatar (26 pt) sits concentric with the pill's rounded end: (36 - 2 border - 26) / 2 = 4 pt above, below and left.
    expect(chip.props.className).toMatch(/(^|\s)h-\[36px\](\s|$)/);
    expect(chip.props.className).toMatch(/(^|\s)pl-\[4px\](\s|$)/);
    await fireEvent.press(chip);
    expect(useSettings.getState().accountCollapsed).toBe(false);
    expect(screen.getByText('userone@email.com')).toBeTruthy();
  });

  it('signed out: NOT SIGNED IN, the prompt, Sign in and Create account (back to Missions after)', async () => {
    await renderWithProviders(<MissionsAccountPanel />);
    expect(screen.getByText('NOT SIGNED IN')).toBeTruthy();
    expect(screen.getByRole('header', { name: 'Sign in to join your team' })).toBeTruthy();
    expect(screen.getByText('Get a callsign and share missions with your team.')).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Account' })).toBeNull();
    // ☰ is there signed out too: About is in it.
    expect(screen.getByRole('button', { name: 'Menu' })).toBeTruthy();
    await fireEvent.press(screen.getByRole('button', { name: 'Sign in' }));
    expect(mockRouter.push).toHaveBeenLastCalledWith({ pathname: '/account/sign-in', params: { from: 'menu' } });
    mockRouter.push.mockClear();
    await fireEvent.press(screen.getByRole('button', { name: 'Create account' }));
    // Create account always sits over Sign in, which its finish steps count on.
    expect(mockRouter.push.mock.calls).toEqual([
      [{ pathname: '/account/sign-in', params: { from: 'menu' } }],
      [{ pathname: '/account/register', params: { from: 'menu' } }],
    ]);
  });

  it('signed out with two accounts, the picker is in the account section', async () => {
    usePhoneAccounts.setState({
      accounts: [
        { userId: 'a', publicId: 'A', callsign: 'WHITE RABBIT', email: 'a@email.com', file: 'rtap.db' },
        { userId: 'b', publicId: 'B', callsign: 'BLUE FOX', email: 'b@email.com', file: 'rtap-b.db' },
      ],
      openUserId: 'a',
    });
    await renderWithProviders(<MissionsAccountPanel />);
    expect(screen.getByRole('button', { name: 'Missions of a@email.com, WHITE RABBIT. Choose account' })).toBeTruthy();
  });

  it('signed out: the pill folds the prompt away and back, with an amber nudge (which fades with the fold)', async () => {
    await renderWithProviders(<MissionsAccountPanel />);
    await fireEvent.press(screen.getByRole('button', { name: 'Not signed in. Hide sign in' }));
    expect(useSettings.getState().accountCollapsed).toBe(true);
    expect(screen.queryByRole('header', { name: 'Sign in to join your team' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Sign in' })).toBeNull();
    expect(screen.getByTestId('sign-in-nudge')).toBeTruthy();
    await fireEvent.press(screen.getByRole('button', { name: 'Not signed in. Show sign in' }));
    expect(screen.getByRole('button', { name: 'Sign in' })).toBeTruthy();
  });

  it('signed out: opens back to its full height after folding, even if it was measured while shut', async () => {
    await renderWithProviders(<MissionsAccountPanel />);
    const layout = (height: number) => ({ nativeEvent: { layout: { x: 0, y: 0, width: 358, height } } });
    const content = () => screen.getByTestId('account-details-content', { includeHiddenElements: true });
    const foldHeight = () => [screen.getByTestId('account-details', { includeHiddenElements: true }).props.style].flat(Infinity).reduce((h, s) => s?.height ?? h, undefined);
    await fireEvent(content(), 'layout', layout(150));
    await fireEvent.press(screen.getByRole('button', { name: 'Not signed in. Hide sign in' }));
    // A phone can lay the content out again at the shut size while it folds.
    await fireEvent(content(), 'layout', layout(0));
    await fireEvent.press(screen.getByRole('button', { name: 'Not signed in. Show sign in' }));
    expect(foldHeight()).toBe(150);
  });

  // Folded in landscape, then turned back to portrait: the panel mounts already folded, inside a box shut to zero.
  it.each([
    ['signed in', USER, 'WHITE RABBIT. Show account'],
    ['signed out', null, 'Not signed in. Show sign in'],
  ])('%s: mounted folded, it still opens to its full height', async (_, user, show) => {
    useAccount.setState({ user });
    useSettings.setState({ accountCollapsed: true });
    await renderWithProviders(<MissionsAccountPanel />);
    const content = screen.getByTestId('account-details-content', { includeHiddenElements: true });
    // Measured out of the layout from the start, so the shut box can't squeeze it to nothing.
    expect([content.props.style].flat(Infinity)).toContainEqual(expect.objectContaining({ position: 'absolute' }));
    await fireEvent(content, 'layout', { nativeEvent: { layout: { x: 0, y: 0, width: 358, height: 150 } } });
    await fireEvent.press(screen.getByRole('button', { name: show }));
    const fold = screen.getByTestId('account-details');
    expect([fold.props.style].flat(Infinity).reduce((h, s) => s?.height ?? h, undefined)).toBe(150);
  });

  it('starts folded when it was left folded', async () => {
    useSettings.setState({ accountCollapsed: true });
    await renderWithProviders(<MissionsAccountPanel />);
    expect(screen.getByRole('button', { name: 'Not signed in. Show sign in' })).toBeTruthy();
    const folded = screen.getByTestId('account-details', { includeHiddenElements: true });
    expect(folded.props.accessibilityElementsHidden).toBe(true);
    expect(folded.props.pointerEvents).toBe('none');
  });

  it('accounts unavailable in this build: only RTAP and ☰, nothing to fold', async () => {
    process.env.EXPO_PUBLIC_API_URL = '';
    useAccount.setState({ user: USER });
    useSettings.setState({ accountCollapsed: true });
    await renderWithProviders(<MissionsAccountPanel />);
    expect(screen.getByText('RTAP')).toBeTruthy();
    expect(screen.queryByText('WHITE RABBIT')).toBeNull();
    expect(screen.queryByRole('button', { name: 'Account' })).toBeNull();
    expect(screen.queryByRole('button', { name: /Show|Hide/ })).toBeNull();
    expect(screen.getByRole('button', { name: 'Menu' })).toBeTruthy();
  });
});
