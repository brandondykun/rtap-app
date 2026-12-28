import { e2eLinksAllowed, parseE2eAuth } from './e2e-sign-in';

const AUTH = {
  user: { id: '6f1c2a40-0000-4000-8000-000000000001', email: 'tester@example.com', preferred_callsign: 'TESTER 1' },
  tokens: { access: 'a.b.c', refresh: 'r-1', access_expires_at: '2026-12-27T10:00:00Z', refresh_expires_at: '2027-01-27T10:00:00Z' },
};

describe('parseE2eAuth', () => {
  it('reads a sign-in response from the link (JSON, as Maestro opens it)', () => {
    expect(parseE2eAuth(JSON.stringify(AUTH))).toEqual(AUTH);
  });

  it('refuses anything that is not a whole sign-in response', () => {
    expect(parseE2eAuth(undefined)).toBeNull();
    expect(parseE2eAuth('')).toBeNull();
    expect(parseE2eAuth('not json')).toBeNull();
    expect(parseE2eAuth(JSON.stringify({ tokens: AUTH.tokens }))).toBeNull();
    expect(parseE2eAuth(JSON.stringify({ user: AUTH.user }))).toBeNull();
    expect(parseE2eAuth(JSON.stringify({ ...AUTH, tokens: { ...AUTH.tokens, refresh: 7 } }))).toBeNull();
    expect(parseE2eAuth(JSON.stringify({ ...AUTH, user: { email: 'x@example.com' } }))).toBeNull();
  });

  it('takes the first value when the parameter comes twice', () => {
    expect(parseE2eAuth([JSON.stringify(AUTH), 'other'])).toEqual(AUTH);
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
