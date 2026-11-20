import { waitFor } from '@testing-library/react-native';

import { onRequestSucceeded } from '@/lib/api/client';
import type { components } from '@/lib/api/schema';
import { saveTokens } from '@/lib/api/tokens';
import { useToast } from '@/stores/toast';
import { DEFAULT_ACCOUNT, useAccount } from '@/stores/account';
import { DEFAULT_PROFILE, useProfile } from '@/stores/profile';

import { flushPendingCallsign, reconcileCallsign, saveCallsign } from './callsign-sync';

type User = components['schemas']['User'];
const secureStore = jest.requireMock('expo-secure-store') as { __store: Map<string, string> };

const user = (preferred_callsign: string): User => ({
  id: '6f1c1f9e-6b3c-4c8e-9f27-2d6f0c0a1b2c',
  email: 'viper1@ridgeline.team',
  email_confirmed: true,
  public_id: 'VPR123',
  preferred_callsign,
  date_joined: '2026-11-19T00:00:00Z',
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
  onRequestSucceeded(null);
  await saveTokens({
    access: 'a',
    refresh: 'r',
    access_expires_at: new Date(Date.now() + 900_000).toISOString(),
    refresh_expires_at: new Date(Date.now() + 9e8).toISOString(),
  });
});

const signIn = (u: User) => useAccount.setState({ user: u });

describe('reconcileCallsign', () => {
  it('a pending edit is PATCHed and wins over the account, then cleared', async () => {
    echoServer(user('VIPER-1'));
    useProfile.setState({ callsign: 'EAGLE 2', callsignPrompted: true });
    signIn(user('VIPER-1'));
    useAccount.setState({ pendingCallsign: 'EAGLE 2' });
    await reconcileCallsign(user('VIPER-1'));
    expect(await sentBodies()).toEqual([{ preferred_callsign: 'EAGLE 2' }]);
    expect(useAccount.getState().pendingCallsign).toBeNull();
    expect(useProfile.getState().callsign).toBe('EAGLE 2');
    expect(useAccount.getState().user?.preferred_callsign).toBe('EAGLE 2');
    expect(toasts()).toBeUndefined();
  });

  it('phone "VIPER 1", account "VIPER-1": the phone becomes VIPER-1 with the toast', async () => {
    useProfile.setState({ callsign: 'VIPER 1', callsignPrompted: true });
    await reconcileCallsign(user('VIPER-1'));
    expect(useProfile.getState().callsign).toBe('VIPER-1');
    expect(toasts()).toBe('Callsign set to VIPER-1 from your account');
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('an empty phone that was asked takes the account callsign with the toast', async () => {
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

  it('account empty, phone set: the phone callsign is PATCHed to me/', async () => {
    echoServer(user(''));
    useProfile.setState({ callsign: 'VIPER 1', callsignPrompted: true });
    signIn(user(''));
    await reconcileCallsign(user(''));
    expect(await sentBodies()).toEqual([{ preferred_callsign: 'VIPER 1' }]);
    expect(useProfile.getState().callsign).toBe('VIPER 1');
  });

  it('both empty: nothing is sent', async () => {
    signIn(user(''));
    await reconcileCallsign(user(''));
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('offline with a pending edit: it stays pending and the phone keeps it', async () => {
    fetchMock.mockImplementation(() => Promise.reject(new TypeError('Network request failed')));
    useProfile.setState({ callsign: 'EAGLE 2', callsignPrompted: true });
    signIn(user('VIPER-1'));
    useAccount.setState({ pendingCallsign: 'EAGLE 2' });
    await reconcileCallsign(user('VIPER-1'));
    expect(useAccount.getState().pendingCallsign).toBe('EAGLE 2');
    expect(useProfile.getState().callsign).toBe('EAGLE 2');
  });
});

describe('saveCallsign', () => {
  it('signed out it is exactly setCallsign: normalized, invalid is false, nothing sent', () => {
    expect(saveCallsign('viper 1')).toBe(true);
    expect(useProfile.getState().callsign).toBe('VIPER 1');
    expect(saveCallsign('bad!!name')).toBe(false);
    expect(useAccount.getState().pendingCallsign).toBeNull();
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('signed in online: the phone changes at once and the account is PATCHed', async () => {
    echoServer(user('VIPER 1'));
    signIn(user('VIPER 1'));
    expect(saveCallsign('eagle 2')).toBe(true);
    expect(useProfile.getState().callsign).toBe('EAGLE 2');
    await waitFor(() => expect(useAccount.getState().pendingCallsign).toBeNull());
    expect(await sentBodies()).toEqual([{ preferred_callsign: 'EAGLE 2' }]);
  });

  it('signed in and clearing the callsign clears it on the account', async () => {
    echoServer(user('VIPER 1'));
    signIn(user('VIPER 1'));
    saveCallsign('');
    await waitFor(() => expect(useAccount.getState().pendingCallsign).toBeNull());
    expect(await sentBodies()).toEqual([{ preferred_callsign: '' }]);
    expect(useProfile.getState().callsign).toBeNull();
  });

  it('offline: the phone changes at once and it stays pending until a request succeeds', async () => {
    fetchMock.mockImplementation(() => Promise.reject(new TypeError('Network request failed')));
    signIn(user('VIPER 1'));
    saveCallsign('eagle 2');
    await flushPendingCallsign();
    expect(useProfile.getState().callsign).toBe('EAGLE 2');
    expect(useAccount.getState().pendingCallsign).toBe('EAGLE 2');
  });
});

describe('flushPendingCallsign', () => {
  it('does nothing signed out or with nothing pending', async () => {
    useAccount.setState({ pendingCallsign: 'EAGLE 2' });
    await flushPendingCallsign();
    signIn(user('X'));
    useAccount.setState({ pendingCallsign: null });
    await flushPendingCallsign();
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('concurrent flushes send once', async () => {
    echoServer(user('VIPER 1'));
    signIn(user('VIPER 1'));
    useAccount.setState({ pendingCallsign: 'EAGLE 2' });
    await Promise.all([flushPendingCallsign(), flushPendingCallsign()]);
    expect(patches()).toHaveLength(1);
  });

  it('its own PATCH does not trigger another flush through the success hook', async () => {
    echoServer(user('VIPER 1'));
    signIn(user('VIPER 1'));
    useAccount.setState({ pendingCallsign: 'EAGLE 2' });
    onRequestSucceeded(() => void flushPendingCallsign());
    await flushPendingCallsign();
    expect(patches()).toHaveLength(1);
  });

  it('a validation error (4xx) drops the pending value instead of retrying', async () => {
    fetchMock.mockImplementation(async () => json(400, { code: 'invalid', detail: 'No.' }));
    signIn(user('VIPER 1'));
    useAccount.setState({ pendingCallsign: 'EAGLE 2' });
    await flushPendingCallsign();
    expect(useAccount.getState().pendingCallsign).toBeNull();
    expect(useProfile.getState().callsign).toBeNull();
  });

  it('a server error (5xx) keeps it pending', async () => {
    fetchMock.mockImplementation(async () => json(503, { detail: 'down' }));
    signIn(user('VIPER 1'));
    useAccount.setState({ pendingCallsign: 'EAGLE 2' });
    await flushPendingCallsign();
    expect(useAccount.getState().pendingCallsign).toBe('EAGLE 2');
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
    expect(useAccount.getState().pendingCallsign).toBeNull();
  });
});

describe('the account screen refresh', () => {
  it('a me/ refresh that shows a different account callsign is reconciled too', async () => {
    useProfile.setState({ callsign: 'VIPER 1', callsignPrompted: true });
    await reconcileCallsign(user('VIPER-1'));
    expect(useProfile.getState().callsign).toBe('VIPER-1');
  });
});
