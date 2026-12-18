import { renderHook } from '@testing-library/react-native';
import { AppState } from 'react-native';

import { api, onRequestSucceeded, termsAgreementCount } from '@/lib/api/client';
import type { components } from '@/lib/api/schema';
import { saveTokens } from '@/lib/api/tokens';
import { DEFAULT_ACCOUNT, useAccount } from '@/stores/account';
import { useTerms } from '@/stores/terms';

import { sendPendingAgreement, usePendingAgreementSend } from './pending-agreement';

const mockFlushCallsign = jest.fn(async () => {});
const mockLiveClears = jest.fn(async () => {});
jest.mock('@/features/account/callsign-sync', () => ({ flushPendingCallsign: () => mockFlushCallsign() }));
jest.mock('@/features/live/sharing-switch', () => ({ runPendingLiveClears: () => mockLiveClears() }));

const secureStore = jest.requireMock('expo-secure-store') as { __store: Map<string, string> };

const USER: components['schemas']['User'] = {
  id: '6f1c1f9e-6b3c-4c8e-9f27-2d6f0c0a1b2c',
  email: 'viper1@ridgeline.team',
  email_confirmed: true,
  needs_terms: true,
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
const PENDING = { userId: USER.id, terms: '2026-12-01', privacy: '2026-12-02' };

const fetchMock = jest.fn();
const json = (status: number, body: unknown) => new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });
const agreePosts = () => fetchMock.mock.calls.map((c) => c[0] as Request).filter((r) => r.url.endsWith('/me/agree-terms/'));

beforeEach(async () => {
  secureStore.__store.clear();
  fetchMock.mockReset();
  globalThis.fetch = fetchMock as unknown as typeof fetch;
  useAccount.setState({ ...DEFAULT_ACCOUNT, user: USER });
  useTerms.setState({ agreed: { terms: '2026-12-01', privacy: '2026-12-02' }, latest: null, pendingAccount: PENDING });
  mockFlushCallsign.mockClear();
  mockLiveClears.mockClear();
  await saveTokens(tokens);
});

describe('sendPendingAgreement', () => {
  it('200: stores the user, clears the waiting agreement, and sends the work owed while behind', async () => {
    fetchMock.mockResolvedValue(json(200, { ...USER, needs_terms: false }));
    await sendPendingAgreement();
    const [req] = agreePosts();
    expect(await req.json()).toEqual({ terms: '2026-12-01', privacy: '2026-12-02' });
    expect(useAccount.getState().user?.needs_terms).toBe(false);
    expect(useTerms.getState().pendingAccount).toBeNull();
    expect(mockFlushCallsign).toHaveBeenCalled();
    expect(mockLiveClears).toHaveBeenCalled();
  });

  it("200: counts the agreement, so answers to requests sent before it don't undo it", async () => {
    const before = termsAgreementCount();
    fetchMock.mockResolvedValue(json(200, { ...USER, needs_terms: false }));
    await sendPendingAgreement();
    expect(termsAgreementCount()).toBe(before + 1);
  });

  it('409 terms_changed: drops it and fetches the new documents, so the gate asks again with them', async () => {
    fetchMock.mockImplementation(async (r: Request) => {
      if (r.url.endsWith('/me/agree-terms/')) return json(409, { code: 'terms_changed', detail: 'Changed.', data: { terms: '2026-12-20', privacy: '2026-12-02' } });
      const kind = r.url.includes('/terms/') ? 'terms' : 'privacy';
      return json(200, { kind, version: kind === 'terms' ? '2026-12-20' : '2026-12-02', title: kind, body: `New ${kind}.`, published_at: '2026-12-20T00:00:00Z' });
    });
    await sendPendingAgreement();
    expect(useTerms.getState().pendingAccount).toBeNull();
    expect(useTerms.getState().latest?.terms.version).toBe('2026-12-20');
    expect(useAccount.getState().user?.needs_terms).toBe(true);
  });

  it('offline or a server error: keeps it for the next try', async () => {
    fetchMock.mockRejectedValue(new TypeError('Network request failed'));
    await sendPendingAgreement();
    expect(useTerms.getState().pendingAccount).toEqual(PENDING);
    fetchMock.mockReset().mockResolvedValue(json(503, { code: 'terms_unavailable', detail: 'Unavailable.' }));
    await sendPendingAgreement();
    expect(useTerms.getState().pendingAccount).toEqual(PENDING);
  });

  it('refused (a 4xx other than 409): drops it, so the gate asks again', async () => {
    fetchMock.mockResolvedValue(json(400, { code: 'invalid', detail: 'No.' }));
    await sendPendingAgreement();
    expect(useTerms.getState().pendingAccount).toBeNull();
  });

  it("another account's waiting agreement is never sent to this one", async () => {
    useTerms.setState({ pendingAccount: { ...PENDING, userId: 'someone-else' } });
    await sendPendingAgreement();
    expect(fetchMock).not.toHaveBeenCalled();
    expect(useTerms.getState().pendingAccount).toEqual({ ...PENDING, userId: 'someone-else' });
  });

  it('nothing waiting, or signed out: no request', async () => {
    useTerms.setState({ pendingAccount: null });
    await sendPendingAgreement();
    useTerms.setState({ pendingAccount: PENDING });
    useAccount.setState({ user: null });
    await sendPendingAgreement();
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('sends once at a time: its own success does not send it again', async () => {
    fetchMock.mockResolvedValue(json(200, { ...USER, needs_terms: false }));
    const stop = onRequestSucceeded(() => void sendPendingAgreement());
    await Promise.all([sendPendingAgreement(), sendPendingAgreement()]);
    stop();
    expect(agreePosts()).toHaveLength(1);
  });
});

describe('usePendingAgreementSend', () => {
  let listener: (s: string) => void = () => {};
  beforeEach(() => {
    jest.spyOn(AppState, 'addEventListener').mockImplementation(((_: string, l: (s: string) => void) => {
      listener = l;
      return { remove: jest.fn() };
    }) as never);
    fetchMock.mockRejectedValue(new TypeError('Network request failed'));
  });
  afterEach(() => jest.restoreAllMocks());

  const settle = () => new Promise((r) => setTimeout(r, 0));

  it('sends on mount, when the app comes to the foreground, after any request succeeds, and after a sign-in', async () => {
    const { unmount } = await renderHook(() => usePendingAgreementSend());
    await settle();
    expect(agreePosts()).toHaveLength(1);

    listener('active');
    await settle();
    expect(agreePosts()).toHaveLength(2);

    // Another request answering proves the server is reachable.
    fetchMock.mockImplementation(async (r: Request) => (r.url.endsWith('/me/agree-terms/') ? json(200, { ...USER, needs_terms: false }) : json(200, USER)));
    await api.GET('/api/v1/me/');
    await settle();
    await settle();
    expect(agreePosts()).toHaveLength(3);
    expect(useTerms.getState().pendingAccount).toBeNull();

    // Signed out with an agreement waiting, then back in: it goes at once.
    fetchMock.mockReset().mockRejectedValue(new TypeError('Network request failed'));
    useAccount.setState({ user: null });
    useTerms.setState({ pendingAccount: PENDING });
    useAccount.setState({ user: USER });
    await settle();
    expect(agreePosts()).toHaveLength(1);
    await unmount();
  });

  it("sends when the server refuses a request for the Terms: online again, with the app open (sync's own retries)", async () => {
    fetchMock.mockRejectedValue(new TypeError('Network request failed'));
    const { unmount } = await renderHook(() => usePendingAgreementSend());
    await settle();
    expect(agreePosts()).toHaveLength(1);
    expect(useTerms.getState().pendingAccount).toEqual(PENDING);

    // Back online: sync asks for a pass and is refused; the waiting agreement goes, and the account is up to date.
    fetchMock.mockReset().mockImplementation(async (r: Request) =>
      r.url.endsWith('/me/agree-terms/') ? json(200, { ...USER, needs_terms: false }) : json(403, { code: 'terms_needed', detail: 'x' }),
    );
    await api.POST('/api/v1/sync/token/');
    await settle();
    await settle();
    expect(agreePosts()).toHaveLength(1);
    expect(useTerms.getState().pendingAccount).toBeNull();
    expect(useAccount.getState().user?.needs_terms).toBe(false);
    await unmount();
  });
});
