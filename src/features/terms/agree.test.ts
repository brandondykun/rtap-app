import type { components } from '@/lib/api/schema';
import { saveTokens } from '@/lib/api/tokens';
import { DEFAULT_ACCOUNT, useAccount } from '@/stores/account';
import { useTerms } from '@/stores/terms';

import { agree } from './agree';
import type { LegalDoc, LegalPair } from './terms-state';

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

const doc = (kind: LegalDoc['kind'], version: string): LegalDoc => ({ kind, version, title: `T ${kind}`, body: `B ${kind}` });
const SHOWN: LegalPair = { terms: doc('terms', '2026-12-01'), privacy: doc('privacy', '2026-12-02') };

const fetchMock = jest.fn();
const json = (status: number, body: unknown) => new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });
const calls = () => fetchMock.mock.calls.map((c) => c[0] as Request);

beforeEach(async () => {
  secureStore.__store.clear();
  fetchMock.mockReset();
  globalThis.fetch = fetchMock as unknown as typeof fetch;
  useAccount.setState({ ...DEFAULT_ACCOUNT, user: null });
  useTerms.setState({ agreed: null, latest: null, pendingAccount: null });
  mockFlushCallsign.mockClear();
  mockLiveClears.mockClear();
  await saveTokens(tokens);
});

const PENDING = { userId: USER.id, terms: '2026-12-01', privacy: '2026-12-02' };

it('device only: records the agreement on the device, with no request', async () => {
  expect(await agree('first', SHOWN)).toBe('ok');
  expect(useTerms.getState().agreed).toEqual({ terms: '2026-12-01', privacy: '2026-12-02' });
  expect(fetchMock).not.toHaveBeenCalled();
});

it('signed in, account not known behind: still posts the shown versions, then stores the user and the device record', async () => {
  useAccount.setState({ user: { ...USER, needs_terms: false } });
  fetchMock.mockResolvedValue(json(200, { ...USER, needs_terms: false, email: 'new@ridgeline.team' }));
  expect(await agree('updated', SHOWN)).toBe('ok');
  const [req] = calls();
  expect(req.url).toMatch(/\/api\/v1\/me\/agree-terms\/$/);
  expect(await req.json()).toEqual({ terms: '2026-12-01', privacy: '2026-12-02' });
  expect(useAccount.getState().user?.email).toBe('new@ridgeline.team');
  expect(useTerms.getState().agreed).toEqual({ terms: '2026-12-01', privacy: '2026-12-02' });
});

it('signed in, account not known behind, offline: the device still agrees', async () => {
  useAccount.setState({ user: { ...USER, needs_terms: false } });
  fetchMock.mockRejectedValue(new TypeError('Network request failed'));
  expect(await agree('updated', SHOWN)).toBe('ok');
  expect(useTerms.getState().agreed).toEqual({ terms: '2026-12-01', privacy: '2026-12-02' });
});

it('signed in, account not known behind, server fails: the device still agrees', async () => {
  useAccount.setState({ user: { ...USER, needs_terms: false } });
  fetchMock.mockResolvedValue(json(503, { code: 'terms_unavailable', detail: 'Unavailable.' }));
  expect(await agree('first', SHOWN)).toBe('ok');
  expect(useTerms.getState().agreed).toEqual({ terms: '2026-12-01', privacy: '2026-12-02' });
});

it('account behind: posts the shown versions, then stores the user and the device record', async () => {
  useAccount.setState({ user: USER });
  fetchMock.mockResolvedValue(json(200, { ...USER, needs_terms: false }));
  expect(await agree('account', SHOWN)).toBe('ok');
  const [req] = calls();
  expect(req.method).toBe('POST');
  expect(req.url).toMatch(/\/api\/v1\/me\/agree-terms\/$/);
  expect(await req.json()).toEqual({ terms: '2026-12-01', privacy: '2026-12-02' });
  expect(useAccount.getState().user?.needs_terms).toBe(false);
  expect(useTerms.getState().agreed).toEqual({ terms: '2026-12-01', privacy: '2026-12-02' });
});

it('device and account behind: one agree does both', async () => {
  useAccount.setState({ user: USER });
  fetchMock.mockResolvedValue(json(200, { ...USER, needs_terms: false }));
  expect(await agree('updated', SHOWN)).toBe('ok');
  expect(calls()).toHaveLength(1);
  expect(useAccount.getState().user?.needs_terms).toBe(false);
  expect(useTerms.getState().agreed).toEqual({ terms: '2026-12-01', privacy: '2026-12-02' });
});

it('409 terms_changed: fetches the new documents and returns changed, leaving the device record', async () => {
  useAccount.setState({ user: USER });
  fetchMock.mockImplementation(async (r: Request) => {
    if (r.url.endsWith('/me/agree-terms/')) return json(409, { code: 'terms_changed', detail: 'Changed.', data: { terms: '2026-12-20', privacy: '2026-12-02' } });
    const kind = r.url.includes('/terms/') ? 'terms' : 'privacy';
    return json(200, { ...doc(kind, kind === 'terms' ? '2026-12-20' : '2026-12-02'), published_at: '2026-12-20T00:00:00Z' });
  });
  expect(await agree('account', SHOWN)).toBe('changed');
  expect(useTerms.getState().latest?.terms.version).toBe('2026-12-20');
  expect(useTerms.getState().agreed).toBeNull();
  expect(useAccount.getState().user?.needs_terms).toBe(true);
});

it('account known behind, offline: the device agrees and the account agreement waits to be sent', async () => {
  useAccount.setState({ user: USER });
  fetchMock.mockRejectedValue(new TypeError('Network request failed'));
  expect(await agree('account', SHOWN)).toBe('ok');
  expect(useTerms.getState().agreed).toEqual({ terms: '2026-12-01', privacy: '2026-12-02' });
  expect(useTerms.getState().pendingAccount).toEqual(PENDING);
});

it('account known behind, server error: the same, sent later', async () => {
  useAccount.setState({ user: USER });
  fetchMock.mockResolvedValue(json(503, { code: 'terms_unavailable', detail: 'Unavailable.' }));
  expect(await agree('account', SHOWN)).toBe('ok');
  expect(useTerms.getState().agreed).toEqual({ terms: '2026-12-01', privacy: '2026-12-02' });
  expect(useTerms.getState().pendingAccount).toEqual(PENDING);
});

it('account not known behind, offline: the account agreement waits too, so it is never asked again', async () => {
  useAccount.setState({ user: { ...USER, needs_terms: false } });
  fetchMock.mockRejectedValue(new TypeError('Network request failed'));
  expect(await agree('updated', SHOWN)).toBe('ok');
  expect(useTerms.getState().pendingAccount).toEqual(PENDING);
});

it('account known behind, refused (a 4xx): returns failed and records nothing', async () => {
  useAccount.setState({ user: USER });
  fetchMock.mockResolvedValue(json(400, { code: 'invalid', detail: 'No.' }));
  expect(await agree('account', SHOWN)).toBe('failed');
  expect(useTerms.getState().agreed).toBeNull();
  expect(useTerms.getState().pendingAccount).toBeNull();
});

it('recorded by the account: sends the work owed while it was behind, and drops an older waiting agreement', async () => {
  useAccount.setState({ user: USER });
  useTerms.setState({ pendingAccount: { userId: USER.id, terms: '2026-11-01', privacy: '2026-11-01' } });
  fetchMock.mockResolvedValue(json(200, { ...USER, needs_terms: false }));
  expect(await agree('account', SHOWN)).toBe('ok');
  expect(useTerms.getState().pendingAccount).toBeNull();
  expect(mockFlushCallsign).toHaveBeenCalledTimes(1);
  expect(mockLiveClears).toHaveBeenCalledTimes(1);
});
