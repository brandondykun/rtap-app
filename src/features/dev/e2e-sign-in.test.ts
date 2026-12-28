import { e2eLinksAllowed, fetchE2eSession, readE2eRefresh } from './e2e-sign-in';

const AUTH = {
  user: { id: '6f1c2a40-0000-4000-8000-000000000001', email: 'tester@example.com', preferred_callsign: 'TESTER 1' },
  tokens: { access: 'a.b.c', refresh: 'r-1', access_expires_at: '2026-12-27T10:00:00Z', refresh_expires_at: '2027-01-27T10:00:00Z' },
};

const REFRESH = 'eyJhbGciOiJSUzI1NiJ9.eyJzdWIiOiIxIn0.c2lnbmF0dXJl';
const API = 'https://staging-api.example.com';

describe('readE2eRefresh', () => {
  it('takes a refresh token (a JWT: three base64url parts), the first if the parameter comes twice', () => {
    expect(readE2eRefresh(REFRESH)).toEqual({ refresh: REFRESH });
    expect(readE2eRefresh([REFRESH, 'other'])).toEqual({ refresh: REFRESH });
  });

  it('says what is wrong otherwise: the length that arrived, never the value', () => {
    expect(readE2eRefresh(undefined)).toEqual({ problem: 'the link has no refresh token.' });
    expect(readE2eRefresh('')).toEqual({ problem: 'the link has no refresh token.' });
    expect(readE2eRefresh([])).toEqual({ problem: 'the link has no refresh token.' });
    expect(readE2eRefresh('abc.def')).toEqual({ problem: "refresh (7 characters) isn't a token." });
    expect(readE2eRefresh('a.b.c%7B')).toEqual({ problem: "refresh (8 characters) isn't a token." });
  });
});

describe('fetchE2eSession', () => {
  const fetchMock = jest.fn<Promise<Response>, [Request]>();
  const realFetch = globalThis.fetch;
  beforeEach(() => {
    fetchMock.mockReset();
    globalThis.fetch = fetchMock as unknown as typeof fetch;
  });
  afterAll(() => {
    globalThis.fetch = realFetch;
  });
  const json = (status: number, body: unknown) =>
    new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });

  it("trades the refresh token for a new pair, then reads the account with it: the same sign-in a password gives", async () => {
    fetchMock.mockResolvedValueOnce(json(200, AUTH.tokens)).mockResolvedValueOnce(json(200, AUTH.user));
    await expect(fetchE2eSession(REFRESH, API)).resolves.toEqual(AUTH);
    const [refresh, me] = fetchMock.mock.calls.map(([request]) => request);
    expect(refresh.method).toBe('POST');
    expect(refresh.url).toBe(`${API}/api/v1/auth/refresh/`);
    expect(await refresh.json()).toEqual({ refresh: REFRESH });
    expect(me.method).toBe('GET');
    expect(me.url).toBe(`${API}/api/v1/me/`);
    expect(me.headers.get('Authorization')).toBe(`Bearer ${AUTH.tokens.access}`);
  });

  it('says which step failed, with its status, never a token', async () => {
    fetchMock.mockResolvedValueOnce(json(401, { code: 'invalid_token' }));
    await expect(fetchE2eSession(REFRESH, API)).rejects.toThrow('the refresh answered 401.');
    fetchMock.mockResolvedValueOnce(json(200, AUTH.tokens)).mockResolvedValueOnce(json(500, {}));
    await expect(fetchE2eSession(REFRESH, API)).rejects.toThrow('me/ answered 500.');
  });

  it('says so when the server is not reached', async () => {
    fetchMock.mockRejectedValueOnce(new TypeError('Network request failed'));
    await expect(fetchE2eSession(REFRESH, API)).rejects.toThrow('the refresh failed: Network request failed');
  });
});

describe('e2eLinksAllowed', () => {
  it('allows a preview or development build on a test server', () => {
    expect(e2eLinksAllowed('preview', 'https://staging-api.example.com')).toBe(true);
    expect(e2eLinksAllowed('development', 'http://10.0.2.2:8080')).toBe(true);
  });

  it('never on the production channel', () => {
    expect(e2eLinksAllowed('production', 'https://staging-api.example.com')).toBe(false);
  });

  it('never against the production API, whatever the channel', () => {
    expect(e2eLinksAllowed('preview', 'https://api.rtap.app')).toBe(false);
    expect(e2eLinksAllowed('preview', 'https://API.rtap.app/')).toBe(false);
  });

  it('never without an API', () => {
    expect(e2eLinksAllowed('preview', null)).toBe(false);
  });
});
