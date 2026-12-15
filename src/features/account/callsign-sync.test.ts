import { waitFor } from '@testing-library/react-native';

import { onRequestSucceeded } from '@/lib/api/client';
import type { components } from '@/lib/api/schema';
import { saveTokens } from '@/lib/api/tokens';
import { useToast } from '@/stores/toast';
import { DEFAULT_ACCOUNT, useAccount } from '@/stores/account';
import { DEFAULT_PHONE_ACCOUNTS, usePhoneAccounts } from '@/stores/phone-accounts';
import { DEFAULT_PROFILE, useProfile } from '@/stores/profile';

import { flushPendingCallsign, reconcileCallsign, saveCallsign } from './callsign-sync';
import { keepSignIn, startCallsignFollowsAccount } from './phone-switch';

const mockDb = { open: 'rtap.db' };
jest.mock('@/lib/db/app-database', () => ({
  getOpenDatabaseFile: () => mockDb.open,
  switchAppDatabase: async (file: string) => {
    mockDb.open = file;
  },
}));

type User = components['schemas']['User'];
const secureStore = jest.requireMock('expo-secure-store') as { __store: Map<string, string> };

const ID = '6f1c1f9e-6b3c-4c8e-9f27-2d6f0c0a1b2c';
const OTHER_ID = '0b7e2c11-58a4-4f0e-a3d2-9c1e7f6b5a40';
const user = (preferred_callsign: string): User => ({
  id: ID,
  email: 'viper1@ridgeline.team',
  email_confirmed: true,
  needs_terms: false,
  public_id: 'VPR123',
  preferred_callsign,
  date_joined: '2026-11-19T00:00:00Z',
  subscription: null, subscription_ended_at: null, op_passes: [], live_locations: false, max_hosted_missions: 100,
});
const json = (status: number, body: unknown) => new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });
const fetchMock = jest.fn();
const patches = () => fetchMock.mock.calls.map((c) => c[0] as Request).filter((r) => r.method === 'PATCH');
const sentBodies = async () => Promise.all(patches().map((r) => r.clone().json()));
/** The server stores what is PATCHed and answers with the user. */
const echoServer = (start: User) => {
  let current = start;
  fetchMock.mockImplementation(async (r: Request) => {
    if (r.method === 'PATCH') current = { ...current, ...((await r.clone().json()) as object) };
    return json(200, current);
  });
};
const toasts = () => useToast.getState().toast?.message;

beforeEach(async () => {
  secureStore.__store.clear();
  fetchMock.mockReset();
  globalThis.fetch = fetchMock as unknown as typeof fetch;
  useToast.setState({ toast: null });
  useProfile.setState({ ...DEFAULT_PROFILE });
  useAccount.setState({ ...DEFAULT_ACCOUNT });
  usePhoneAccounts.setState(DEFAULT_PHONE_ACCOUNTS);
  mockDb.open = 'rtap.db';
  await saveTokens({
    access: 'a',
    refresh: 'r',
    access_expires_at: new Date(Date.now() + 900_000).toISOString(),
    refresh_expires_at: new Date(Date.now() + 9e8).toISOString(),
  });
});

const signIn = (u: User) => useAccount.setState({ user: u });
const pending = (value: string, userId = ID) => ({ [userId]: value });
const tokensFor = (n: number) => ({
  access: `a${n}`,
  refresh: `r${n}`,
  access_expires_at: new Date(Date.now() + 900_000).toISOString(),
  refresh_expires_at: new Date(Date.now() + 9e8).toISOString(),
});

describe('reconcileCallsign', () => {
  it('a pending edit is PATCHed and wins over the account, then cleared', async () => {
    echoServer(user('VIPER-1'));
    useProfile.setState({ callsign: 'EAGLE 2', callsignPrompted: true });
    signIn(user('VIPER-1'));
    useAccount.setState({ pendingCallsigns: pending('EAGLE 2') });
    await reconcileCallsign(user('VIPER-1'));
    await waitFor(() => expect(useAccount.getState().pendingCallsigns).toEqual({}));
    expect(await sentBodies()).toEqual([{ preferred_callsign: 'EAGLE 2' }]);
    expect(useProfile.getState().callsign).toBe('EAGLE 2');
    expect(useAccount.getState().user?.preferred_callsign).toBe('EAGLE 2');
    expect(toasts()).toBeUndefined();
  });

  it('device "VIPER 1", account "VIPER-1": the device becomes VIPER-1 with the toast', async () => {
    useProfile.setState({ callsign: 'VIPER 1', callsignPrompted: true });
    await reconcileCallsign(user('VIPER-1'));
    expect(useProfile.getState().callsign).toBe('VIPER-1');
    expect(toasts()).toBe('Callsign set to VIPER-1 from your account');
    // The callsign is set apart in the toast (bold mono).
    expect(useToast.getState().toast?.emphasis).toBe('VIPER-1');
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('an empty device that was asked takes the account callsign with the toast', async () => {
    useProfile.setState({ callsign: null, callsignPrompted: true });
    await reconcileCallsign(user('VIPER-1'));
    expect(useProfile.getState().callsign).toBe('VIPER-1');
    expect(toasts()).toBe('Callsign set to VIPER-1 from your account');
  });

  it('first launch (empty, never asked): takes it with no toast and skips the callsign card', async () => {
    await reconcileCallsign(user('VIPER-1'));
    expect(useProfile.getState()).toMatchObject({ callsign: 'VIPER-1', callsignPrompted: true });
    expect(toasts()).toBeUndefined();
  });

  it('equal callsigns: nothing changes, no toast', async () => {
    useProfile.setState({ callsign: 'VIPER-1', callsignPrompted: true });
    await reconcileCallsign(user('VIPER-1'));
    expect(toasts()).toBeUndefined();
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('account empty, device set: the device callsign is PATCHed to me/', async () => {
    echoServer(user(''));
    useProfile.setState({ callsign: 'VIPER 1', callsignPrompted: true });
    signIn(user(''));
    await reconcileCallsign(user(''));
    await waitFor(() => expect(useAccount.getState().pendingCallsigns).toEqual({}));
    expect(await sentBodies()).toEqual([{ preferred_callsign: 'VIPER 1' }]);
    expect(useProfile.getState().callsign).toBe('VIPER 1');
  });

  it('both empty: nothing is sent', async () => {
    signIn(user(''));
    await reconcileCallsign(user(''));
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('an account callsign that only differs by spacing or case is the same: no change, no toast', async () => {
    useProfile.setState({ callsign: 'VIPER 1', callsignPrompted: true });
    await reconcileCallsign(user('viper  1'));
    expect(useProfile.getState().callsign).toBe('VIPER 1');
    expect(toasts()).toBeUndefined();
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('a sign-in that switched accounts sets the callsign without a toast', async () => {
    useProfile.setState({ callsign: 'VIPER 1', callsignPrompted: true });
    await reconcileCallsign(user('GHOST 3'), { quiet: true });
    expect(useProfile.getState().callsign).toBe('GHOST 3');
    expect(toasts()).toBeUndefined();
  });

  it('offline with a pending edit: it stays pending and the device keeps it', async () => {
    fetchMock.mockImplementation(() => Promise.reject(new TypeError('Network request failed')));
    useProfile.setState({ callsign: 'EAGLE 2', callsignPrompted: true });
    signIn(user('VIPER-1'));
    useAccount.setState({ pendingCallsigns: pending('EAGLE 2') });
    await reconcileCallsign(user('VIPER-1'));
    expect(useAccount.getState().pendingCallsigns).toEqual(pending('EAGLE 2'));
    expect(useProfile.getState().callsign).toBe('EAGLE 2');
  });
});

describe('saveCallsign', () => {
  it('signed out it is exactly setCallsign: normalized, invalid is false, nothing sent', () => {
    expect(saveCallsign('viper 1')).toBe(true);
    expect(useProfile.getState().callsign).toBe('VIPER 1');
    expect(saveCallsign('bad!!name')).toBe(false);
    expect(useAccount.getState().pendingCallsigns).toEqual({});
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('signed in online: the device changes at once and the account is PATCHed', async () => {
    echoServer(user('VIPER 1'));
    signIn(user('VIPER 1'));
    expect(saveCallsign('eagle 2')).toBe(true);
    expect(useProfile.getState().callsign).toBe('EAGLE 2');
    await waitFor(() => expect(useAccount.getState().pendingCallsigns).toEqual({}));
    expect(await sentBodies()).toEqual([{ preferred_callsign: 'EAGLE 2' }]);
  });

  it('signed in, clearing the callsign is refused: nothing changes or is sent', async () => {
    echoServer(user('VIPER 1'));
    signIn(user('VIPER 1'));
    useProfile.getState().setCallsign('VIPER 1');
    expect(saveCallsign('  ')).toBe(false);
    await flushPendingCallsign();
    expect(useAccount.getState().pendingCallsigns).toEqual({});
    expect(await sentBodies()).toEqual([]);
    expect(useProfile.getState().callsign).toBe('VIPER 1');
  });

  it('offline: the device changes at once and it stays pending until a request succeeds', async () => {
    fetchMock.mockImplementation(() => Promise.reject(new TypeError('Network request failed')));
    signIn(user('VIPER 1'));
    saveCallsign('eagle 2');
    await flushPendingCallsign();
    expect(useProfile.getState().callsign).toBe('EAGLE 2');
    expect(useAccount.getState().pendingCallsigns).toEqual(pending('EAGLE 2'));
  });
});

describe('saveCallsign signed out with an account on the device', () => {
  it('records the edit as pending for the open account and sends nothing', () => {
    usePhoneAccounts.getState().setOpen(usePhoneAccounts.getState().remember(user('VIPER 1')).userId);
    expect(saveCallsign('eagle 2')).toBe(true);
    expect(useProfile.getState().callsign).toBe('EAGLE 2');
    expect(useAccount.getState().pendingCallsigns).toEqual(pending('EAGLE 2'));
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('clearing it records an empty pending edit', () => {
    usePhoneAccounts.getState().setOpen(usePhoneAccounts.getState().remember(user('VIPER 1')).userId);
    saveCallsign('');
    expect(useAccount.getState().pendingCallsigns).toEqual(pending(''));
  });
});

describe('flushPendingCallsign', () => {
  it('does nothing signed out or with nothing pending', async () => {
    useAccount.setState({ pendingCallsigns: pending('EAGLE 2') });
    await flushPendingCallsign();
    signIn(user('X'));
    useAccount.setState({ pendingCallsigns: {} });
    await flushPendingCallsign();
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('concurrent flushes send once', async () => {
    echoServer(user('VIPER 1'));
    signIn(user('VIPER 1'));
    useAccount.setState({ pendingCallsigns: pending('EAGLE 2') });
    await Promise.all([flushPendingCallsign(), flushPendingCallsign()]);
    expect(patches()).toHaveLength(1);
  });

  it('its own PATCH does not trigger another flush through the success hook', async () => {
    echoServer(user('VIPER 1'));
    signIn(user('VIPER 1'));
    useAccount.setState({ pendingCallsigns: pending('EAGLE 2') });
    const stop = onRequestSucceeded(() => void flushPendingCallsign());
    await flushPendingCallsign();
    stop();
    expect(patches()).toHaveLength(1);
  });

  it('a validation error (4xx) drops the pending value instead of retrying', async () => {
    fetchMock.mockImplementation(async () => json(400, { code: 'invalid', detail: 'No.' }));
    signIn(user('VIPER 1'));
    useAccount.setState({ pendingCallsigns: pending('EAGLE 2') });
    await flushPendingCallsign();
    expect(useAccount.getState().pendingCallsigns).toEqual({});
    expect(useProfile.getState().callsign).toBeNull();
  });

  it('a 403 terms_needed keeps it pending: the account agrees, then it goes', async () => {
    fetchMock.mockImplementation(async () => json(403, { code: 'terms_needed', detail: 'Agree first.' }));
    signIn(user('VIPER 1'));
    useAccount.setState({ pendingCallsigns: pending('EAGLE 2') });
    await flushPendingCallsign();
    expect(useAccount.getState().pendingCallsigns).toEqual(pending('EAGLE 2'));
  });

  it('a server error (5xx) keeps it pending', async () => {
    fetchMock.mockImplementation(async () => json(503, { detail: 'down' }));
    signIn(user('VIPER 1'));
    useAccount.setState({ pendingCallsigns: pending('EAGLE 2') });
    await flushPendingCallsign();
    expect(useAccount.getState().pendingCallsigns).toEqual(pending('EAGLE 2'));
  });

  it('an edit made while a PATCH is out is sent next, not lost', async () => {
    echoServer(user('VIPER 1'));
    signIn(user('VIPER 1'));
    saveCallsign('one');
    saveCallsign('two');
    await flushPendingCallsign();
    await new Promise((r) => setTimeout(r, 0));
    const bodies = await sentBodies();
    expect(bodies[bodies.length - 1]).toEqual({ preferred_callsign: 'TWO' });
    expect(useAccount.getState().pendingCallsigns).toEqual({});
  });
});

describe('the account screen refresh', () => {
  it('a me/ refresh that shows a different account callsign is reconciled too', async () => {
    useProfile.setState({ callsign: 'VIPER 1', callsignPrompted: true });
    await reconcileCallsign(user('VIPER-1'));
    expect(useProfile.getState().callsign).toBe('VIPER-1');
  });
});

describe('a pending callsign belongs to the account it was made on', () => {
  it('signed out with an edit pending, another account signs in: its callsign is untouched and the edit kept for its own account', async () => {
    const other: User = { ...user('GHOST 3'), id: OTHER_ID, email: 'ghost3@ridgeline.team' };
    echoServer(other);
    // A edits offline, then signs out before it is sent.
    fetchMock.mockImplementationOnce(() => Promise.reject(new TypeError('Network request failed')));
    signIn(user('VIPER 1'));
    saveCallsign('eagle 2');
    await flushPendingCallsign();
    expect(useAccount.getState().pendingCallsigns).toEqual(pending('EAGLE 2'));
    await useAccount.getState().signOut();
    const tried = patches().length;
    // B signs in.
    await useAccount.getState().signedIn({ user: other, tokens: tokensFor(2) });
    expect(useAccount.getState().pendingCallsigns).toEqual(pending('EAGLE 2'));
    await reconcileCallsign(other);
    await flushPendingCallsign();
    expect(patches()).toHaveLength(tried);
    expect(useProfile.getState().callsign).toBe('GHOST 3');
    expect(useAccount.getState().pendingCallsigns).toEqual(pending('EAGLE 2'));
  });

  it("another account's edit is never sent to the account signed in, and stays for its own", async () => {
    const other: User = { ...user('GHOST 3'), id: OTHER_ID };
    echoServer(other);
    useProfile.setState({ callsign: 'GHOST 3', callsignPrompted: true });
    signIn(other);
    useAccount.setState({ pendingCallsigns: pending('EAGLE 2') });
    await flushPendingCallsign();
    expect(patches()).toHaveLength(0);
    expect(useAccount.getState().pendingCallsigns).toEqual(pending('EAGLE 2'));
    await reconcileCallsign(other);
    expect(patches()).toHaveLength(0);
    expect(useAccount.getState().pendingCallsigns).toEqual(pending('EAGLE 2'));
  });

  it('the session ended with an edit pending, the same account signs back in: the edit is sent', async () => {
    fetchMock.mockImplementation(() => Promise.reject(new TypeError('Network request failed')));
    signIn(user('VIPER 1'));
    saveCallsign('eagle 2');
    await flushPendingCallsign();
    useAccount.getState().sessionEnded();
    echoServer(user('VIPER 1'));
    await useAccount.getState().signedIn({ user: user('VIPER 1'), tokens: tokensFor(3) });
    expect(useAccount.getState().pendingCallsigns).toEqual(pending('EAGLE 2'));
    await reconcileCallsign(user('VIPER 1'));
    await waitFor(() => expect(useAccount.getState().pendingCallsigns).toEqual({}));
    expect(await sentBodies()).toEqual([{ preferred_callsign: 'EAGLE 2' }]);
    expect(useProfile.getState().callsign).toBe('EAGLE 2');
  });
});

describe('a callsign per account', () => {
  let stop: () => void = () => {};
  afterEach(() => stop());

  it("a callsign edited while signed out waits for that account's next sign-in", async () => {
    stop = startCallsignFollowsAccount();
    const viper = user('VIPER 1');
    const ghost: User = { ...user('GHOST 3'), id: OTHER_ID, email: 'ghost3@ridgeline.team' };
    const sent: { auth: string | null; body: unknown; signedInAs: string | undefined }[] = [];
    fetchMock.mockImplementation(async (r: Request) => {
      if (r.method !== 'PATCH') return new Response(null, { status: 204 });
      const body = (await r.clone().json()) as object;
      sent.push({ auth: r.headers.get('Authorization'), body, signedInAs: useAccount.getState().user?.id });
      return json(200, { ...viper, ...body });
    });
    useProfile.setState({ callsign: 'VIPER 1', callsignPrompted: true });

    // A signs in first on this phone, then out; signed out, A's callsign is edited.
    await keepSignIn({ user: viper, tokens: tokensFor(1) });
    await reconcileCallsign(viper);
    await useAccount.getState().signOut();
    saveCallsign('eagle 2');
    expect(useAccount.getState().pendingCallsigns).toEqual(pending('EAGLE 2'));

    // B signs in (a switch) and out: A's edit is neither sent to B nor dropped.
    const toB = await keepSignIn({ user: ghost, tokens: tokensFor(2) });
    await reconcileCallsign(ghost, { quiet: toB.switched });
    await flushPendingCallsign();
    expect(useProfile.getState().callsign).toBe('GHOST 3');
    await useAccount.getState().signOut();
    expect(sent).toEqual([]);
    expect(useAccount.getState().pendingCallsigns).toEqual(pending('EAGLE 2'));

    // A signs back in: the phone shows A's edit and it is sent to A, while signed in as A.
    const toA = await keepSignIn({ user: viper, tokens: tokensFor(3) });
    expect(useProfile.getState().callsign).toBe('EAGLE 2');
    await reconcileCallsign(viper, { quiet: toA.switched });
    await waitFor(() => expect(useAccount.getState().pendingCallsigns).toEqual({}));
    expect(sent).toEqual([{ auth: 'Bearer a3', body: { preferred_callsign: 'EAGLE 2' }, signedInAs: ID }]);
    expect(useProfile.getState().callsign).toBe('EAGLE 2');
    expect(usePhoneAccounts.getState().accounts.find((a) => a.userId === ID)?.callsign).toBe('EAGLE 2');
    expect(toasts()).toBeUndefined();
  });
});
