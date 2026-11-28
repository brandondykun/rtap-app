import { ACCOUNTS_UNAVAILABLE } from './config';
import { failureMessage, OfflineError, toFailure, UnavailableError } from './errors';

const json = (status: number, headers: Record<string, string> = {}) =>
  new Response(null, { status, headers: { 'Content-Type': 'application/json', ...headers } });

describe('toFailure', () => {
  it("maps expo/fetch's FetchError (the app's fetch, when the request can't go out) to offline", () => {
    // expo/fetch replaces the global fetch and throws its own FetchError, not a TypeError, with no network.
    // As expo/fetch defines it (expo/src/winter/fetch/FetchErrors.ts): it sets no name, and prefixes the message.
    class FetchError extends Error {
      constructor(message: string) {
        super(`fetch failed: ${message}`);
      }
    }
    expect(toFailure(new FetchError('java.net.UnknownHostException: Unable to resolve host'))).toEqual({ kind: 'offline' });
  });

  it('an error of our own, thrown while sending, is not taken for offline', () => {
    expect(toFailure(new Error('boom'))).toMatchObject({ kind: 'api', code: 'unknown' });
  });

  it('maps a network TypeError to offline', () => {
    expect(toFailure(new TypeError('Network request failed'))).toEqual({ kind: 'offline' });
  });

  it('maps the offline and unavailable errors', () => {
    expect(toFailure(new OfflineError())).toEqual({ kind: 'offline' });
    expect(toFailure(new UnavailableError())).toEqual({ kind: 'unavailable' });
  });

  it('maps a 429 with the wait from its data', () => {
    const body = { code: 'throttled', detail: 'Request was throttled.', data: { retry_after: 42 } };
    expect(toFailure(body, json(429))).toEqual({ kind: 'rate_limited', waitSeconds: 42 });
  });

  it('falls back to the Retry-After header on a 429 without data', () => {
    expect(toFailure({ code: 'throttled', detail: 'x' }, json(429, { 'Retry-After': '7' }))).toEqual({
      kind: 'rate_limited',
      waitSeconds: 7,
    });
  });

  it('maps a 400 with field errors', () => {
    const body = { code: 'invalid', detail: 'Invalid input.', fields: { email: ['Enter a valid email address.'] } };
    expect(toFailure(body, json(400))).toEqual({
      kind: 'api',
      status: 400,
      code: 'invalid',
      detail: 'Invalid input.',
      fields: { email: ['Enter a valid email address.'] },
    });
  });

  it('flattens nested and single-string field errors', () => {
    const body = { code: 'invalid', detail: 'Invalid input.', fields: { password: 'Too short.', profile: { callsign: ['Bad.'] } } };
    expect(toFailure(body, json(400))).toMatchObject({ fields: { password: ['Too short.'], 'profile.callsign': ['Bad.'] } });
  });

  it('maps a 403 account_pending_deletion with its data', () => {
    const body = {
      code: 'account_pending_deletion',
      detail: 'This account is scheduled for deletion.',
      data: { deletion_due_at: '2026-12-20T10:00:00Z' },
    };
    expect(toFailure(body, json(403))).toEqual({
      kind: 'api',
      status: 403,
      code: 'account_pending_deletion',
      detail: 'This account is scheduled for deletion.',
      fields: {},
      data: { deletion_due_at: '2026-12-20T10:00:00Z' },
    });
  });

  it('maps a body that is not the API error shape to a generic api failure', () => {
    expect(toFailure('<html>Bad gateway</html>', json(502))).toMatchObject({ kind: 'api', status: 502, code: 'unknown' });
  });
});

describe('failureMessage', () => {
  it('uses the exact no-connection copy', () => {
    expect(failureMessage({ kind: 'offline' })).toBe('No connection. Try again when you have signal.');
  });

  it('says accounts are unavailable in this build', () => {
    expect(failureMessage({ kind: 'unavailable' })).toBe(ACCOUNTS_UNAVAILABLE);
  });

  it('gives the wait when rate limited', () => {
    expect(failureMessage({ kind: 'rate_limited', waitSeconds: 30 })).toBe('Too many tries. Wait 30 s.');
  });

  it("shows the API's detail", () => {
    expect(failureMessage({ kind: 'api', status: 401, code: 'invalid_credentials', detail: 'Wrong email or password.', fields: {} })).toBe(
      'Wrong email or password.',
    );
  });
});
