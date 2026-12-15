import { waitFor } from '@testing-library/react-native';

import type { components } from '@/lib/api/schema';
import { DEFAULT_ACCOUNT, useAccount } from '@/stores/account';
import { DEFAULT_PHONE_ACCOUNTS, usePhoneAccounts } from '@/stores/phone-accounts';
import { DEFAULT_PROFILE, useProfile } from '@/stores/profile';
import { useToast } from '@/stores/toast';

import { afterSignIn } from './after-sign-in';

const mockRouter = { push: jest.fn(), replace: jest.fn(), back: jest.fn(), dismiss: jest.fn(), dismissAll: jest.fn() };
jest.mock('expo-router', () => ({
  get router() {
    return mockRouter;
  },
}));
const mockDb = { open: 'rtap.db' };
jest.mock('@/lib/db/app-database', () => ({
  getOpenDatabaseFile: () => mockDb.open,
  switchAppDatabase: async (file: string) => {
    mockDb.open = file;
  },
}));

const secureStore = jest.requireMock('expo-secure-store') as { __store: Map<string, string> };

const RES: components['schemas']['AuthResponse'] = {
  user: {
    id: '6f1c1f9e-6b3c-4c8e-9f27-2d6f0c0a1b2c',
    email: 'viper1@ridgeline.team',
    email_confirmed: true,
    needs_terms: false,
    public_id: 'VPR123',
    preferred_callsign: '',
    date_joined: '2026-11-19T00:00:00Z',
    subscription: null, subscription_ended_at: null, op_passes: [], live_locations: false, max_hosted_missions: 100,
  },
  tokens: {
    access: 'access-1',
    refresh: 'refresh-1',
    access_expires_at: new Date(Date.now() + 15 * 60_000).toISOString(),
    refresh_expires_at: new Date(Date.now() + 30 * 24 * 3600_000).toISOString(),
  },
};

const fetchMock = jest.fn();

beforeEach(() => {
  secureStore.__store.clear();
  fetchMock.mockReset();
  globalThis.fetch = fetchMock as unknown as typeof fetch;
  useAccount.setState(DEFAULT_ACCOUNT);
  usePhoneAccounts.setState(DEFAULT_PHONE_ACCOUNTS);
  mockDb.open = 'rtap.db';
  useProfile.setState({ ...DEFAULT_PROFILE, callsign: 'VIPER 1', callsignPrompted: true });
  for (const fn of Object.values(mockRouter)) fn.mockClear();
});

describe('afterSignIn', () => {
  it('leaves the account screens without waiting for the callsign to reach the account', async () => {
    // The account has no callsign, so the phone's is sent; the server never answers.
    fetchMock.mockImplementation(() => new Promise(() => {}));
    await afterSignIn(RES, 'menu', 2);
    expect(mockRouter.dismiss).toHaveBeenCalledWith(2);
    expect(useAccount.getState().user?.id).toBe(RES.user.id);
    await waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(1));
    expect((fetchMock.mock.calls[0][0] as Request).method).toBe('PATCH');
  });

  it('still brings the account callsign to the device before leaving', async () => {
    await afterSignIn({ ...RES, user: { ...RES.user, preferred_callsign: 'GHOST 3' } }, 'welcome');
    expect(useProfile.getState().callsign).toBe('GHOST 3');
    expect(mockRouter.replace).toHaveBeenCalledWith('/');
  });

  it('from the menu, a switch ends on the missions list', async () => {
    // Another account's missions are open: this sign-in switches to a file of its own.
    const other = { ...RES.user, id: '0b9e2a77-1c4d-4f5e-8a6b-7c8d9e0f1a2b', email: 'ghost@ridgeline.team' };
    usePhoneAccounts.getState().setOpen(usePhoneAccounts.getState().remember(other).userId);
    fetchMock.mockImplementation(() => new Promise(() => {}));

    await afterSignIn(RES, 'menu', 2);

    expect(mockDb.open).toBe(`rtap-${RES.user.id}.db`);
    expect(mockRouter.dismissAll).toHaveBeenCalledTimes(1);
    expect(mockRouter.dismiss).not.toHaveBeenCalled();
    expect(useAccount.getState().user?.id).toBe(RES.user.id);
  });

  it("a switch shows the incoming account's callsign with no toast", async () => {
    useToast.setState({ toast: null });
    const other = { ...RES.user, id: '0b9e2a77-1c4d-4f5e-8a6b-7c8d9e0f1a2b', email: 'ghost@ridgeline.team', preferred_callsign: 'VIPER 1' };
    usePhoneAccounts.getState().setOpen(usePhoneAccounts.getState().remember(other).userId);

    await afterSignIn({ ...RES, user: { ...RES.user, preferred_callsign: 'GHOST 3' } }, 'menu');

    expect(useProfile.getState().callsign).toBe('GHOST 3');
    expect(useToast.getState().toast).toBeNull();
  });
});
