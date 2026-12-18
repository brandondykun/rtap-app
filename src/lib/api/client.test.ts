import Storage from 'expo-sqlite/kv-store';

import { api, forgetTokens, migrateTokens, onRequestSucceeded, onSessionEnded, onTermsNeeded, onTermsRefused, refreshOnce, termsAgreed } from './client';
import { failureMessage, NO_CONNECTION, SERVER_DETAIL, toFailure } from './errors';
import type { components } from './schema';
import { loadTokens, saveTokens } from './tokens';

type TokenPair = components['schemas']['TokenPair'];

const secureStore = jest.requireMock('expo-secure-store') as { __store: Map<string, string>; getItemAsync: jest.Mock; setItemAsync: jest.Mock };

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

const iso = (offsetMs: number) => new Date(Date.now() + offsetMs).toISOString();
const pair = (n: number, { expired = false } = {}): TokenPair => ({
  access: `access-${n}`,
  refresh: `refresh-${n}`,
  access_expires_at: iso(expired ? -60_000 : 15 * 60_000),
  refresh_expires_at: iso(30 * 24 * 3600_000),
});

const jsonResponse = (status: number, body: unknown) =>
  new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });

type Server = {
  /** Answers POST /auth/refresh/ given the refresh token sent. */
  refresh: (token: string) => Response | Promise<Response>;
  /** Answers every other request. */
  resource: (req: Request) => Response | Promise<Response>;
};

let server: Server;
// Stands in for the account store, which src/lib can't import; src/stores/account.test.ts covers the store's side.
const sessionEndedHandler = jest.fn();
const fetchMock = jest.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
  const req = input instanceof Request ? input : new Request(input, init);
  if (new URL(req.url).pathname === '/api/v1/auth/refresh/') {
    const { refresh } = (await req.json()) as { refresh: string };
    return server.refresh(refresh);
  }
  return server.resource(req);
});

const refreshCalls = () => fetchMock.mock.calls.filter(([input]) => String((input as Request).url).endsWith('/auth/refresh/'));
const resourceCalls = () => fetchMock.mock.calls.filter(([input]) => !String((input as Request).url).endsWith('/auth/refresh/'));
const authOf = (call: unknown[]) => (call[0] as Request).headers.get('Authorization');

/** A server whose current pair is n: it accepts access-n, and rotates refresh-n to n + 1. */
function rotatingServer(start: number): Server {
  let current = start;
  return {
    refresh: (token) => {
      if (token !== `refresh-${current}`) return jsonResponse(401, { code: 'session_revoked', detail: 'Session ended.' });
      current += 1;
      return jsonResponse(200, pair(current));
    },
    resource: (req) =>
      req.headers.get('Authorization') === `Bearer access-${current}`
        ? jsonResponse(200, USER)
        : jsonResponse(401, { code: 'token_invalid', detail: 'Token is invalid or expired.' }),
  };
}

beforeEach(async () => {
  process.env.EXPO_PUBLIC_API_URL = 'http://api.test';
  secureStore.__store.clear();
  fetchMock.mockClear();
  globalThis.fetch = fetchMock as unknown as typeof fetch;
  sessionEndedHandler.mockClear();
  onSessionEnded(sessionEndedHandler);
});

describe('token migration and refresh', () => {
  const secure = jest.requireMock('expo-secure-store') as { __accessible: Map<string, string> };
  beforeEach(async () => {
    secure.__accessible.clear();
    await Storage.removeItem('tokens.afterFirstUnlock');
  });

  it('keeps the pair a refresh saved while the migration waited', async () => {
    await saveTokens(pair(1));
    secure.__accessible.set('auth.access', 'WHEN_UNLOCKED');
    secure.__accessible.set('auth.refresh', 'WHEN_UNLOCKED');
    let release!: () => void;
    const gate = new Promise<void>((r) => (release = r));
    server = {
      refresh: async () => {
        await gate;
        return jsonResponse(200, pair(2));
      },
      resource: () => jsonResponse(200, USER),
    };
    const refreshing = refreshOnce();
    const migrating = migrateTokens();
    release();
    await Promise.all([refreshing, migrating]);
    expect((await loadTokens())?.refresh).toBe('refresh-2');
    expect(secure.__accessible.get('auth.refresh')).toBe('AFTER_FIRST_UNLOCK');
  });

  it('holds a refresh back until the migration is done', async () => {
    await saveTokens(pair(1));
    server = { refresh: () => jsonResponse(200, pair(2)), resource: () => jsonResponse(200, USER) };
    const migrating = migrateTokens();
    const refreshing = refreshOnce();
    await Promise.all([migrating, refreshing]);
    expect((await loadTokens())?.refresh).toBe('refresh-2');
  });
});

describe('api client', () => {
  it('adds the bearer header when signed in', async () => {
    await saveTokens(pair(1));
    server = rotatingServer(1);
    const { data } = await api.GET('/api/v1/me/');
    expect(data).toEqual(USER);
    expect(authOf(resourceCalls()[0])).toBe('Bearer access-1');
    expect(refreshCalls()).toHaveLength(0);
  });

  it('tells the success handler after a signed-in request succeeds, not signed out or on failure', async () => {
    const handler = jest.fn();
    const other = jest.fn();
    const stop = onRequestSucceeded(handler);
    const stopOther = onRequestSucceeded(other);
    server = rotatingServer(1);
    await api.GET('/api/v1/me/');
    expect(handler).not.toHaveBeenCalled();
    await saveTokens(pair(1));
    await api.GET('/api/v1/me/');
    expect(handler).toHaveBeenCalledTimes(1);
    expect(other).toHaveBeenCalledTimes(1);
    server.resource = () => jsonResponse(500, { detail: 'x' });
    await api.GET('/api/v1/me/');
    expect(handler).toHaveBeenCalledTimes(1);
    // Each registration is removed on its own.
    stopOther();
    server.resource = () => jsonResponse(200, USER);
    await api.GET('/api/v1/me/');
    expect(handler).toHaveBeenCalledTimes(2);
    expect(other).toHaveBeenCalledTimes(1);
    stop();
  });

  it('a request sent while a refresh re-saves the pair (its delete-then-set) waits for it and goes with the new token', async () => {
    await saveTokens(pair(1));
    server = rotatingServer(1);
    let reachedGap!: () => void;
    const inGap = new Promise<void>((r) => (reachedGap = r));
    let release!: () => void;
    const gate = new Promise<void>((r) => (release = r));
    const original = secureStore.setItemAsync.getMockImplementation()!;
    secureStore.setItemAsync.mockImplementation(async (key: string, ...rest: unknown[]) => {
      // The access entry has just been deleted: the stored pair reads as none until it is set.
      if (key === 'auth.access') {
        reachedGap();
        await gate;
      }
      return original(key, ...rest);
    });
    try {
      const refreshing = refreshOnce();
      await inGap;
      expect(await loadTokens()).toBeNull();
      const request = api.GET('/api/v1/me/');
      release();
      await refreshing;
      const { data, response } = await request;
      expect(response.status).toBe(200);
      expect(data).toEqual(USER);
      expect(authOf(resourceCalls()[0])).toBe('Bearer access-2');
    } finally {
      secureStore.setItemAsync.mockImplementation(original);
    }
  });

  it('sends no bearer header when signed out', async () => {
    server = rotatingServer(1);
    await api.GET('/api/v1/me/');
    expect(authOf(resourceCalls()[0])).toBeNull();
    expect(refreshCalls()).toHaveLength(0);
  });

  it('refreshes an expired access token before the request', async () => {
    await saveTokens(pair(1, { expired: true }));
    server = rotatingServer(1);
    const { data } = await api.GET('/api/v1/me/');
    expect(data).toEqual(USER);
    expect(refreshCalls()).toHaveLength(1);
    expect(resourceCalls()).toHaveLength(1);
    expect(authOf(resourceCalls()[0])).toBe('Bearer access-2');
    expect((await loadTokens())?.refresh).toBe('refresh-2');
  });

  it('refreshes an access token within 30 s of expiring', async () => {
    await saveTokens({ ...pair(1), access_expires_at: iso(20_000) });
    server = rotatingServer(1);
    await api.GET('/api/v1/me/');
    expect(refreshCalls()).toHaveLength(1);
  });

  it('shares one refresh between two expired requests and a third started mid-refresh', async () => {
    await saveTokens(pair(1, { expired: true }));
    const base = rotatingServer(1);
    let releaseRefresh!: () => void;
    const refreshHeld = new Promise<void>((resolve) => (releaseRefresh = resolve));
    let refreshStarted!: () => void;
    const started = new Promise<void>((resolve) => (refreshStarted = resolve));
    server = {
      ...base,
      refresh: async (token) => {
        refreshStarted();
        await refreshHeld;
        return base.refresh(token);
      },
    };

    const first = api.GET('/api/v1/me/');
    const second = api.GET('/api/v1/me/');
    await started;
    const third = api.GET('/api/v1/me/');
    releaseRefresh();
    const results = await Promise.all([first, second, third]);

    expect(refreshCalls()).toHaveLength(1);
    expect(results.map((r) => r.data)).toEqual([USER, USER, USER]);
    expect(resourceCalls().map(authOf)).toEqual(['Bearer access-2', 'Bearer access-2', 'Bearer access-2']);
  });

  it('refreshes and retries once when a request gets 401, re-sending its body', async () => {
    await saveTokens(pair(1));
    // The server already rotated (e.g. the access token was revoked early): access-1 now gets 401.
    let current = 1;
    const bodies: unknown[] = [];
    server = {
      refresh: (token) => {
        if (token !== 'refresh-1') return jsonResponse(401, { code: 'session_revoked', detail: 'x' });
        current = 2;
        return jsonResponse(200, pair(2));
      },
      resource: async (req) => {
        bodies.push(await req.json());
        return req.headers.get('Authorization') === `Bearer access-${current}` && current === 2
          ? jsonResponse(200, USER)
          : jsonResponse(401, { code: 'token_invalid', detail: 'x' });
      },
    };
    const { data } = await api.PATCH('/api/v1/me/', { body: { preferred_callsign: 'VIPER 7' } });
    expect(data).toEqual(USER);
    expect(refreshCalls()).toHaveLength(1);
    expect(resourceCalls().map(authOf)).toEqual(['Bearer access-1', 'Bearer access-2']);
    expect(bodies).toEqual([{ preferred_callsign: 'VIPER 7' }, { preferred_callsign: 'VIPER 7' }]);
  });

  it('retries only once: a second 401 is returned as the answer', async () => {
    await saveTokens(pair(1));
    server = {
      refresh: () => jsonResponse(200, pair(2)),
      resource: () => jsonResponse(401, { code: 'permission_denied', detail: 'x' }),
    };
    const { error, response } = await api.GET('/api/v1/me/');
    expect(response.status).toBe(401);
    expect(error).toMatchObject({ code: 'permission_denied' });
    expect(refreshCalls()).toHaveLength(1);
    expect(resourceCalls()).toHaveLength(2);
  });

  it('does not refresh on a 401 to a request sent without a token', async () => {
    server = {
      refresh: () => jsonResponse(200, pair(2)),
      resource: () => jsonResponse(401, { code: 'invalid_credentials', detail: 'Wrong email or password.' }),
    };
    const { response } = await api.POST('/api/v1/auth/login/', { body: { email: 'a@b.co', password: 'pw' } });
    expect(response.status).toBe(401);
    expect(refreshCalls()).toHaveLength(0);
  });

  it('reports offline and stays signed in when the refresh cannot reach the server', async () => {
    const saved = pair(1, { expired: true });
    await saveTokens(saved);
    server = {
      refresh: () => Promise.reject(new TypeError('Network request failed')),
      resource: () => jsonResponse(200, USER),
    };
    await expect(refreshOnce()).resolves.toBe('offline');
    const error = await api.GET('/api/v1/me/').catch((e: unknown) => e);
    expect(toFailure(error)).toEqual({ kind: 'offline' });
    expect(sessionEndedHandler).not.toHaveBeenCalled();
    expect(await loadTokens()).toEqual(saved);
    expect(resourceCalls()).toHaveLength(0);
  });

  it('keeps the session when the refresh gets a server error, and says the server is at fault (not "No connection")', async () => {
    await saveTokens(pair(1, { expired: true }));
    server = { refresh: () => jsonResponse(500, { code: 'server_error', detail: 'x' }), resource: () => jsonResponse(200, USER) };
    await expect(refreshOnce()).resolves.toBe('server_error');
    const error = await api.GET('/api/v1/me/').catch((e: unknown) => e);
    const failure = toFailure(error);
    expect(failure).toEqual({ kind: 'api', status: 500, code: 'unknown', detail: SERVER_DETAIL, fields: {} });
    expect(failureMessage(failure)).not.toBe(NO_CONNECTION);
    expect(sessionEndedHandler).not.toHaveBeenCalled();
    expect((await loadTokens())?.refresh).toBe('refresh-1');
    expect(resourceCalls()).toHaveLength(0);
  });

  it('a 5xx with no error body is worded as the server failing', async () => {
    await saveTokens(pair(1));
    server = { refresh: () => jsonResponse(200, pair(2)), resource: () => new Response('<html>Bad gateway</html>', { status: 502 }) };
    const { error, response } = await api.GET('/api/v1/me/');
    expect(toFailure(error, response)).toEqual({ kind: 'api', status: 502, code: 'unknown', detail: SERVER_DETAIL, fields: {} });
  });

  it('recovers when a lost refresh response is retried with the old token within the grace window', async () => {
    await saveTokens(pair(1, { expired: true }));
    // The server rotates to 2 but the response never arrives; a retry of refresh-1 within the grace gets pair 2.
    let rotated = false;
    server = {
      refresh: (token) => {
        if (token !== 'refresh-1') return jsonResponse(401, { code: 'session_revoked', detail: 'x' });
        if (!rotated) {
          rotated = true;
          return Promise.reject(new TypeError('Network request failed'));
        }
        return jsonResponse(200, pair(2));
      },
      resource: (req) =>
        req.headers.get('Authorization') === 'Bearer access-2' ? jsonResponse(200, USER) : jsonResponse(401, { code: 'token_invalid', detail: 'x' }),
    };
    await expect(api.GET('/api/v1/me/')).rejects.toBeDefined();
    const { data } = await api.GET('/api/v1/me/');
    expect(data).toEqual(USER);
    expect(refreshCalls()).toHaveLength(2);
    expect((await loadTokens())?.refresh).toBe('refresh-2');
    expect(sessionEndedHandler).not.toHaveBeenCalled();
  });

  it('ends the session on a 401 from refresh: clears the tokens and calls the session-ended handler', async () => {
    await saveTokens(pair(1, { expired: true }));
    server = {
      refresh: () => jsonResponse(401, { code: 'session_revoked', detail: 'Session ended.' }),
      resource: () => jsonResponse(401, { code: 'not_authenticated', detail: 'x' }),
    };
    await expect(refreshOnce()).resolves.toBe('ended');
    expect(sessionEndedHandler).toHaveBeenCalledTimes(1);
    expect(await loadTokens()).toBeNull();
    expect(secureStore.__store.size).toBe(0);
  });

  it('never saves a refreshed pair once the tokens were forgotten, even mid-read', async () => {
    await saveTokens(pair(1, { expired: true }));
    const base = rotatingServer(1);
    let answered = false;
    server = {
      ...base,
      refresh: (token) => {
        answered = true;
        return base.refresh(token);
      },
    };
    // The refresh's own check reads the old pair just before a sign-out forgets it.
    const real = secureStore.getItemAsync.getMockImplementation()!;
    secureStore.getItemAsync.mockImplementation(async (key: string) => {
      const value = await real(key);
      if (answered && key === 'auth.refresh') void forgetTokens();
      return value;
    });
    try {
      await expect(refreshOnce()).resolves.toBe('ended');
    } finally {
      secureStore.getItemAsync.mockImplementation(real);
    }
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(await loadTokens()).toBeNull();
    expect(secureStore.__store.size).toBe(0);
    expect(sessionEndedHandler).not.toHaveBeenCalled();
  });

  it('reports unavailable when the build has no API URL', async () => {
    delete process.env.EXPO_PUBLIC_API_URL;
    await saveTokens(pair(1, { expired: true }));
    server = rotatingServer(1);
    const error = await api.GET('/api/v1/me/').catch((e: unknown) => e);
    expect(toFailure(error)).toEqual({ kind: 'unavailable' });
    expect(fetchMock).not.toHaveBeenCalled();
    expect(sessionEndedHandler).not.toHaveBeenCalled();
  });

  describe('terms_needed', () => {
    const termsHandler = jest.fn();
    beforeEach(() => {
      termsHandler.mockClear();
      onTermsNeeded(termsHandler);
    });
    afterAll(() => onTermsNeeded(null));

    it('a 403 terms_needed calls the handler and returns the response', async () => {
      await saveTokens(pair(1));
      server = { refresh: () => jsonResponse(200, pair(2)), resource: () => jsonResponse(403, { code: 'terms_needed', detail: 'Agree to the Terms.' }) };
      const { error, response } = await api.GET('/api/v1/me/');
      expect(termsHandler).toHaveBeenCalledTimes(1);
      expect(response.status).toBe(403);
      expect(error).toEqual({ code: 'terms_needed', detail: 'Agree to the Terms.' });
    });

    it("a refusal to a request sent before the account's agreement was recorded doesn't mark it behind again", async () => {
      await saveTokens(pair(1));
      server = {
        refresh: () => jsonResponse(200, pair(2)),
        resource: () => {
          // The agreement is recorded while this request is out: its refusal is older news.
          termsAgreed();
          return jsonResponse(403, { code: 'terms_needed', detail: 'Agree to the Terms.' });
        },
      };
      await api.GET('/api/v1/me/');
      expect(termsHandler).not.toHaveBeenCalled();
    });

    it('every terms_needed refusal tells the refusal listeners (a waiting agreement can go now)', async () => {
      const refused = jest.fn();
      const stop = onTermsRefused(refused);
      await saveTokens(pair(1));
      server = { refresh: () => jsonResponse(200, pair(2)), resource: () => jsonResponse(403, { code: 'terms_needed', detail: 'x' }) };
      await api.POST('/api/v1/sync/token/');
      server.resource = () => jsonResponse(403, { code: 'permission_denied', detail: 'x' });
      await api.GET('/api/v1/me/');
      expect(refused).toHaveBeenCalledTimes(1);
      stop();
      server.resource = () => jsonResponse(403, { code: 'terms_needed', detail: 'x' });
      await api.GET('/api/v1/me/');
      expect(refused).toHaveBeenCalledTimes(1);
    });

    it('another 403 does not', async () => {
      await saveTokens(pair(1));
      server = { refresh: () => jsonResponse(200, pair(2)), resource: () => jsonResponse(403, { code: 'permission_denied', detail: 'x' }) };
      await api.GET('/api/v1/me/');
      server.resource = () => new Response('<html>Forbidden</html>', { status: 403 });
      await api.GET('/api/v1/me/');
      expect(termsHandler).not.toHaveBeenCalled();
    });
  });
});
