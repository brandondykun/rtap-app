import { e2eLinksAllowed, parseE2eAuth } from './e2e-sign-in';

const AUTH = {
  user: { id: '6f1c2a40-0000-4000-8000-000000000001', email: 'tester@example.com', preferred_callsign: 'TESTER 1' },
  tokens: { access: 'a.b.c', refresh: 'r-1', access_expires_at: '2026-12-27T10:00:00Z', refresh_expires_at: '2027-01-27T10:00:00Z' },
};

/** The link's value as .maestro/scripts/api.js writes it: the JSON's UTF-8 bytes in base64url, without padding. */
const link = (value: unknown) => Buffer.from(JSON.stringify(value), 'utf8').toString('base64url');

describe('parseE2eAuth', () => {
  it('reads a sign-in response from the link (base64url JSON, as Maestro opens it)', () => {
    expect(parseE2eAuth(link(AUTH))).toEqual(AUTH);
  });

  it('keeps characters outside ASCII (a callsign with accents)', () => {
    const accented = { ...AUTH, user: { ...AUTH.user, preferred_callsign: 'ÉLAN ✓' } };
    expect(parseE2eAuth(link(accented))).toEqual(accented);
  });

  it('decodes without atob, which the app’s JavaScript engine lacks (Jest has it)', () => {
    const { atob } = globalThis as { atob?: unknown };
    delete (globalThis as { atob?: unknown }).atob;
    try {
      expect(parseE2eAuth(link(AUTH))).toEqual(AUTH);
    } finally {
      (globalThis as { atob?: unknown }).atob = atob;
    }
  });

  it('decodes every padding length the same as Node', () => {
    for (const name of ['A', 'AB', 'ABC', 'ABCD', 'ABCDE', 'ÉLAN ✓']) {
      const value = { ...AUTH, user: { ...AUTH.user, preferred_callsign: name } };
      expect(parseE2eAuth(link(value))).toEqual(value);
    }
  });

  it('refuses plain JSON: iOS hands the app a partly decoded link, so only base64url arrives intact', () => {
    expect(parseE2eAuth(JSON.stringify(AUTH))).toBeNull();
  });

  it('refuses anything that is not a whole sign-in response', () => {
    expect(parseE2eAuth(undefined)).toBeNull();
    expect(parseE2eAuth('')).toBeNull();
    expect(parseE2eAuth('not base64 !')).toBeNull();
    expect(parseE2eAuth(Buffer.from('not json').toString('base64url'))).toBeNull();
    expect(parseE2eAuth(link({ tokens: AUTH.tokens }))).toBeNull();
    expect(parseE2eAuth(link({ user: AUTH.user }))).toBeNull();
    expect(parseE2eAuth(link({ ...AUTH, tokens: { ...AUTH.tokens, refresh: 7 } }))).toBeNull();
    expect(parseE2eAuth(link({ ...AUTH, user: { email: 'x@example.com' } }))).toBeNull();
  });

  it('takes the first value when the parameter comes twice', () => {
    expect(parseE2eAuth([link(AUTH), 'other'])).toEqual(AUTH);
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
