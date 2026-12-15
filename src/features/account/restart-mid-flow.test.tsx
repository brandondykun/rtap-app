import { screen, waitFor } from '@testing-library/react-native';
import Storage from 'expo-sqlite/kv-store';

import MissionsRoute from '@/app/index';
import type { components } from '@/lib/api/schema';
import { loadTokens, saveTokens } from '@/lib/api/tokens';
import { DEFAULT_ACCOUNT, isSignedIn, useAccount } from '@/stores/account';
import { DEFAULT_PROFILE, useProfile } from '@/stores/profile';
import { renderWithProviders } from '@/test-utils/render';

import { AccountScreen } from './AccountScreen';

const mockRouter = { push: jest.fn(), replace: jest.fn(), back: jest.fn(), dismiss: jest.fn() };
jest.mock('expo-router', () => {
  const { Text: MockText } = jest.requireActual('react-native');
  return {
    useRouter: () => mockRouter,
    get router() {
      return mockRouter;
    },
    Redirect: ({ href }: { href: string }) => <MockText testID="redirect">{href}</MockText>,
  };
});
jest.mock('@/features/missions/MissionsScreen', () => {
  const { Text: MockText } = jest.requireActual('react-native');
  return { MissionsScreen: () => <MockText testID="missions">Missions</MockText> };
});

const secureStore = jest.requireMock('expo-secure-store') as { __store: Map<string, string> };

/** Registered, not yet confirmed: the app was closed on Confirm email. */
const UNCONFIRMED: components['schemas']['User'] = {
  id: '6f1c1f9e-6b3c-4c8e-9f27-2d6f0c0a1b2c',
  email: 'viper1@ridgeline.team',
  email_confirmed: false,
  needs_terms: false,
  public_id: 'VPR123',
  preferred_callsign: 'VIPER 1',
  date_joined: '2026-11-19T00:00:00Z',
  subscription: null, subscription_ended_at: null, op_passes: [], live_locations: false, max_hosted_missions: 100,
};
const TOKENS = {
  access: 'access-1',
  refresh: 'refresh-1',
  access_expires_at: new Date(Date.now() + 15 * 60_000).toISOString(),
  refresh_expires_at: new Date(Date.now() + 30 * 24 * 3600_000).toISOString(),
};

const fetchMock = jest.fn();
const json = (status: number, body: unknown) => new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });

beforeEach(async () => {
  secureStore.__store.clear();
  fetchMock.mockReset();
  fetchMock.mockImplementation(async () => json(200, UNCONFIRMED));
  globalThis.fetch = fetchMock as unknown as typeof fetch;
  useAccount.setState(DEFAULT_ACCOUNT);
  useProfile.setState(DEFAULT_PROFILE);
});

describe('restarting part way through creating an account', () => {
  it('comes back signed in to the missions (not the welcome), and Account asks to confirm the email', async () => {
    // What the phone holds after Create account, then the app killed on Confirm email.
    Storage.setItemSync('profile', JSON.stringify({ state: { callsign: 'VIPER 1', callsignPrompted: true, landingSeen: true }, version: 1 }));
    Storage.setItemSync('account', JSON.stringify({ state: { user: UNCONFIRMED, pendingCallsign: null, accountsNote: 'done', sessionEndedNotice: false }, version: 1 }));
    await saveTokens(TOKENS);

    await useProfile.persist.rehydrate();
    await useAccount.persist.rehydrate();
    // The root layout's start-up work.
    useAccount.getState().initAccountsNote(useProfile.getState().landingSeen);
    await useAccount.getState().forgetOrphanTokens();

    expect(isSignedIn(useAccount.getState())).toBe(true);
    expect(useAccount.getState().user).toEqual(UNCONFIRMED);
    expect(await loadTokens()).toEqual(TOKENS);

    await renderWithProviders(<MissionsRoute />);
    expect(screen.queryByTestId('redirect')).toBeNull();
    expect(screen.getByTestId('missions')).toBeTruthy();
    await screen.unmount();

    await renderWithProviders(<AccountScreen />);
    expect(screen.getByText('viper1@ridgeline.team')).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Confirm email' })).toBeTruthy();
    await waitFor(() => expect(fetchMock).toHaveBeenCalled());
  });
});
