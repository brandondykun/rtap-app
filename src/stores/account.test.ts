import Storage from 'expo-sqlite/kv-store';

import type { components } from '@/lib/api/schema';
import { api, refreshOnce, termsNeeded } from '@/lib/api/client';
import { loadTokens, saveTokens } from '@/lib/api/tokens';

import { DEFAULT_ACCOUNT, isSignedIn, useAccount } from './account';
import { usePhoneAccounts } from './phone-accounts';
import { useProfile } from './profile';

const secureStore = jest.requireMock('expo-secure-store') as { __store: Map<string, string> };

const USER: components['schemas']['User'] = {
  id: '6f1c1f9e-6b3c-4c8e-9f27-2d6f0c0a1b2c',
  email: 'viper@example.com',
  email_confirmed: true,
  needs_terms: false,
  public_id: 'VPR123',
  preferred_callsign: 'VIPER 6',
  date_joined: '2026-11-01T00:00:00Z',
  subscription: null, subscription_ended_at: null, op_passes: [], live_locations: false, max_hosted_missions: 100,
};
const TOKENS: components['schemas']['TokenPair'] = {
  access: 'access-secret-1',
  refresh: 'refresh-secret-1',
  access_expires_at: new Date(Date.now() + 15 * 60_000).toISOString(),
  refresh_expires_at: new Date(Date.now() + 30 * 24 * 3600_000).toISOString(),
};

const storedRaw = () => Storage.getItemSync('account') ?? '';
const stored = () => JSON.parse(storedRaw() || '{}').state;
const fetchMock = jest.fn();

beforeEach(() => {
  secureStore.__store.clear();
  fetchMock.mockReset();
  globalThis.fetch = fetchMock as unknown as typeof fetch;
  useAccount.setState(DEFAULT_ACCOUNT);
});

describe('account store', () => {
  it('starts signed out with the accounts note not yet decided', () => {
    expect(useAccount.getState()).toMatchObject({ user: null, pendingCallsigns: {}, accountsNote: 'unset', sessionEndedNotice: false });
    expect(isSignedIn(useAccount.getState())).toBe(false);
  });

  it('saves the tokens to secure storage and the user to the store when signed in', async () => {
    await useAccount.getState().signedIn({ user: USER, tokens: TOKENS });
    expect(isSignedIn(useAccount.getState())).toBe(true);
    expect(await loadTokens()).toEqual(TOKENS);
    expect(stored().user).toEqual(USER);
  });

  it('never persists the tokens', async () => {
    await useAccount.getState().signedIn({ user: USER, tokens: TOKENS });
    useAccount.getState().setPendingCallsign(USER.id, 'VIPER 6');
    const raw = storedRaw();
    expect(raw).not.toContain('access');
    expect(raw).not.toContain('refresh');
    expect(raw).not.toContain(TOKENS.access);
    expect(raw).not.toContain(TOKENS.refresh);
  });

  it('signs out: tells the server, then clears the tokens and user', async () => {
    await useAccount.getState().signedIn({ user: USER, tokens: TOKENS });
    fetchMock.mockResolvedValue(new Response(null, { status: 204 }));
    await useAccount.getState().signOut();
    expect(fetchMock).toHaveBeenCalledTimes(1);
    const req = fetchMock.mock.calls[0][0] as Request;
    expect(new URL(req.url).pathname).toBe('/api/v1/auth/logout/');
    expect(req.headers.get('Authorization')).toBe(`Bearer ${TOKENS.access}`);
    expect(useAccount.getState().user).toBeNull();
    expect(await loadTokens()).toBeNull();
  });

  it('signs out even when the logout call fails offline', async () => {
    await useAccount.getState().signedIn({ user: USER, tokens: TOKENS });
    fetchMock.mockRejectedValue(new TypeError('Network request failed'));
    await useAccount.getState().signOut();
    expect(useAccount.getState().user).toBeNull();
    expect(await loadTokens()).toBeNull();
    expect(secureStore.__store.size).toBe(0);
    expect(useAccount.getState().sessionEndedNotice).toBe(false);
  });

  it('signs out at once when the logout call hangs, and a refresh still out never brings the tokens back', async () => {
    await useAccount.getState().signedIn({ user: USER, tokens: { ...TOKENS, access_expires_at: new Date(Date.now() - 60_000).toISOString() } });
    let releaseRefresh!: (r: Response) => void;
    let refreshStarted!: () => void;
    const started = new Promise<void>((resolve) => (refreshStarted = resolve));
    const logoutCalls: Request[] = [];
    fetchMock.mockImplementation((req: Request) => {
      const path = new URL(req.url).pathname;
      if (path === '/api/v1/auth/refresh/') {
        refreshStarted();
        return new Promise<Response>((resolve) => (releaseRefresh = resolve));
      }
      if (path === '/api/v1/auth/logout/') {
        logoutCalls.push(req);
        return new Promise<Response>(() => {}); // Never answers.
      }
      return Promise.resolve(new Response(JSON.stringify({ code: 'not_authenticated', detail: 'x' }), { status: 401 }));
    });
    // A request whose expired token is being refreshed when the user signs out.
    const request = api.GET('/api/v1/me/').catch(() => null);
    await started;

    const outcome = await Promise.race([
      useAccount.getState().signOut().then(() => 'signed out'),
      new Promise((resolve) => setTimeout(() => resolve('hung'), 200)),
    ]);
    expect(outcome).toBe('signed out');
    expect(useAccount.getState().user).toBeNull();
    expect(await loadTokens()).toBeNull();
    // The logout went out with the old token, straight: no refresh of its own.
    expect(logoutCalls).toHaveLength(1);
    expect(logoutCalls[0].headers.get('Authorization')).toBe(`Bearer ${TOKENS.access}`);

    // The refresh answers after the sign-out: its pair is never saved.
    const next = { ...TOKENS, access: 'access-secret-2', refresh: 'refresh-secret-2' };
    releaseRefresh(new Response(JSON.stringify(next), { status: 200, headers: { 'Content-Type': 'application/json' } }));
    await request;
    expect(await loadTokens()).toBeNull();
    expect(secureStore.__store.size).toBe(0);
    expect(useAccount.getState()).toMatchObject({ user: null, sessionEndedNotice: false });
    expect(fetchMock.mock.calls.filter(([r]) => new URL((r as Request).url).pathname === '/api/v1/auth/refresh/')).toHaveLength(1);
  });

  it('ends the session: clears tokens and user and shows the notice until dismissed', async () => {
    await useAccount.getState().signedIn({ user: USER, tokens: TOKENS });
    useAccount.getState().sessionEnded();
    await Promise.resolve();
    expect(useAccount.getState()).toMatchObject({ user: null, sessionEndedNotice: true });
    expect(await loadTokens()).toBeNull();
    useAccount.getState().dismissSessionEnded();
    expect(useAccount.getState().sessionEndedNotice).toBe(false);
  });

  it('shows no session-ended notice to someone who was not signed in', () => {
    useAccount.getState().sessionEnded();
    expect(useAccount.getState().sessionEndedNotice).toBe(false);
  });

  it('clears the session-ended notice on the next sign-in', async () => {
    useAccount.setState({ user: USER });
    useAccount.getState().sessionEnded();
    await useAccount.getState().signedIn({ user: USER, tokens: TOKENS });
    expect(useAccount.getState().sessionEndedNotice).toBe(false);
  });

  it('marks the signed-in user as needing the Terms, and does nothing when signed out', () => {
    useAccount.getState().markNeedsTerms();
    expect(useAccount.getState().user).toBeNull();
    useAccount.setState({ user: USER });
    termsNeeded();
    expect(useAccount.getState().user?.needs_terms).toBe(true);
  });

  it('updates the user and the pending callsign', () => {
    useAccount.getState().setUser(USER);
    useAccount.getState().setPendingCallsign(USER.id, 'VIPER 6');
    expect(stored()).toMatchObject({ user: USER, pendingCallsigns: { [USER.id]: 'VIPER 6' } });
    useAccount.getState().setPendingCallsign(USER.id, null);
    expect(useAccount.getState().pendingCallsigns).toEqual({});
  });

  it('shows the accounts note to an existing install and not to a new one, deciding once', () => {
    useAccount.getState().initAccountsNote(true);
    expect(useAccount.getState().accountsNote).toBe('show');
    useAccount.getState().initAccountsNote(false);
    expect(useAccount.getState().accountsNote).toBe('show');

    useAccount.setState({ accountsNote: 'unset' });
    useAccount.getState().initAccountsNote(false);
    expect(useAccount.getState().accountsNote).toBe('done');
    useAccount.getState().initAccountsNote(true);
    expect(useAccount.getState().accountsNote).toBe('done');
  });

  it('marks the accounts note answered', () => {
    useAccount.getState().initAccountsNote(true);
    useAccount.getState().answerAccountsNote();
    expect(stored().accountsNote).toBe('done');
  });

  it('forgets tokens left in secure storage with no signed-in user (e.g. after a reinstall)', async () => {
    await useAccount.getState().signedIn({ user: USER, tokens: TOKENS });
    useAccount.setState({ user: null });
    await useAccount.getState().forgetOrphanTokens();
    expect(await loadTokens()).toBeNull();
  });

  it('keeps the tokens of a signed-in user at start', async () => {
    await useAccount.getState().signedIn({ user: USER, tokens: TOKENS });
    await useAccount.getState().forgetOrphanTokens();
    expect(await loadTokens()).toEqual(TOKENS);
  });

  it("keeps each account's pending callsign; another account's sign-in leaves it", async () => {
    const OTHER_ID = '0b7e2c11-58a4-4f0e-a3d2-9c1e7f6b5a40';
    useAccount.getState().setPendingCallsign(USER.id, 'VIPER 6');
    useAccount.getState().setPendingCallsign(OTHER_ID, 'GHOST 3');
    await useAccount.getState().signedIn({ user: USER, tokens: TOKENS });
    expect(useAccount.getState().pendingCallsigns).toEqual({ [USER.id]: 'VIPER 6', [OTHER_ID]: 'GHOST 3' });
    await useAccount.getState().signedIn({ user: { ...USER, id: OTHER_ID }, tokens: TOKENS });
    expect(useAccount.getState().pendingCallsigns).toEqual({ [USER.id]: 'VIPER 6', [OTHER_ID]: 'GHOST 3' });
    useAccount.getState().setPendingCallsign(OTHER_ID, null);
    expect(useAccount.getState().pendingCallsigns).toEqual({ [USER.id]: 'VIPER 6' });
    expect(stored().pendingCallsigns).toEqual({ [USER.id]: 'VIPER 6' });
  });

  it('reads back stored pending callsigns, dropping invalid entries', async () => {
    Storage.setItemSync('account', JSON.stringify({ state: { user: USER, pendingCallsigns: { [USER.id]: 'VIPER 6', other: 4 } }, version: 1 }));
    await useAccount.persist.rehydrate();
    expect(useAccount.getState().pendingCallsigns).toEqual({ [USER.id]: 'VIPER 6' });
  });

  it('migrates the old single pending callsign', async () => {
    Storage.setItemSync('account', JSON.stringify({ state: { user: USER, pendingCallsign: { userId: USER.id, value: 'VIPER 6' } }, version: 1 }));
    await useAccount.persist.rehydrate();
    expect(useAccount.getState().pendingCallsigns).toEqual({ [USER.id]: 'VIPER 6' });
    expect(useAccount.getState()).not.toHaveProperty('pendingCallsign');
    // An old value with no account, or none at all, migrates to nothing pending.
    useAccount.setState(DEFAULT_ACCOUNT);
    Storage.setItemSync('account', JSON.stringify({ state: { user: USER, pendingCallsign: 'VIPER 6' }, version: 1 }));
    await useAccount.persist.rehydrate();
    expect(useAccount.getState().pendingCallsigns).toEqual({});
    Storage.setItemSync('account', JSON.stringify({ state: { user: USER, pendingCallsign: null }, version: 1 }));
    await useAccount.persist.rehydrate();
    expect(useAccount.getState().pendingCallsigns).toEqual({});
  });

  it('ignores invalid persisted values', async () => {
    Storage.setItemSync('account', JSON.stringify({ state: { user: { id: 3 }, accountsNote: 'maybe', sessionEndedNotice: 'yes', pendingCallsigns: 4 }, version: 1 }));
    await useAccount.persist.rehydrate();
    expect(useAccount.getState()).toMatchObject({ user: null, accountsNote: 'unset', sessionEndedNotice: false, pendingCallsigns: {} });
  });

  describe('with the API client', () => {
    const expired = { ...TOKENS, access_expires_at: new Date(Date.now() - 60_000).toISOString() };

    beforeEach(async () => {
      useAccount.setState({ user: USER });
      useProfile.setState({ callsign: 'VIPER 6', callsignPrompted: true, landingSeen: true });
      await saveTokens(expired);
    });

    it('signs out with the session-ended notice on a 401 from refresh, leaving the local profile alone', async () => {
      fetchMock.mockResolvedValue(
        new Response(JSON.stringify({ code: 'session_revoked', detail: 'Session ended.' }), {
          status: 401,
          headers: { 'Content-Type': 'application/json' },
        }),
      );
      await expect(refreshOnce()).resolves.toBe('ended');
      expect(useAccount.getState()).toMatchObject({ user: null, sessionEndedNotice: true });
      expect(await loadTokens()).toBeNull();
      expect(useProfile.getState()).toMatchObject({ callsign: 'VIPER 6', callsignPrompted: true, landingSeen: true });
    });

    it('stays signed in, tokens kept, when the refresh is offline', async () => {
      fetchMock.mockRejectedValue(new TypeError('Network request failed'));
      await expect(refreshOnce()).resolves.toBe('offline');
      expect(useAccount.getState()).toMatchObject({ user: USER, sessionEndedNotice: false });
      expect(await loadTokens()).toEqual(expired);
    });
  });
});

describe('account store and the device accounts', () => {
  beforeEach(() => usePhoneAccounts.setState({ accounts: [], openUserId: null }));

  it("setUser refreshes the device account's callsign", () => {
    usePhoneAccounts.getState().remember(USER);
    useAccount.getState().setUser({ ...USER, preferred_callsign: 'RENAMED' });
    expect(usePhoneAccounts.getState().accounts).toMatchObject([{ userId: USER.id, callsign: 'RENAMED', file: 'rtap.db' }]);
  });

  it("setUser leaves the callsign of an account with an unsent edit: that edit is its latest", () => {
    usePhoneAccounts.getState().remember({ ...USER, preferred_callsign: 'EAGLE 2' });
    useAccount.getState().setPendingCallsign(USER.id, 'EAGLE 2');
    useAccount.getState().setUser({ ...USER, preferred_callsign: 'RENAMED', email: 'new@example.com' });
    expect(usePhoneAccounts.getState().accounts).toMatchObject([{ userId: USER.id, callsign: 'EAGLE 2', email: 'new@example.com' }]);
  });

  it('setUser never adds an account to the device', () => {
    useAccount.getState().setUser(USER);
    expect(usePhoneAccounts.getState().accounts).toEqual([]);
  });

  it('signOut and sessionEnded leave the device accounts and the open account alone', async () => {
    usePhoneAccounts.getState().remember(USER);
    usePhoneAccounts.getState().setOpen(USER.id);
    const before = usePhoneAccounts.getState().accounts;
    await useAccount.getState().signedIn({ user: USER, tokens: TOKENS });
    await useAccount.getState().signOut();
    useAccount.getState().sessionEnded();
    expect(usePhoneAccounts.getState().accounts).toEqual(before);
    expect(usePhoneAccounts.getState().openUserId).toBe(USER.id);
  });
});
