import type { components } from '@/lib/api/schema';

type AuthResponse = components['schemas']['AuthResponse'];

/**
 * Maestro's sign-in link (`<scheme>://e2e-sign-in?auth=…`): a test run signs a test user in on staging from its script
 * (a session of its own) and opens this link with the whole sign-in response, so a flow that only needs to start signed
 * in skips the Sign in screen. The real Sign in screen keeps its own flows. Never on the production channel or against
 * the production API; the link is kept out of Sentry (`redactBreadcrumb`).
 * Design: root docs/superpowers/specs/2026-12-27-e2e-sign-in-link-design.md
 */

const PRODUCTION_API = /^https?:\/\/api\.rtap\.app(\/|$)/i;

/** Whether this build may take Maestro's links (sign-in, reset): not the production channel, and an API that isn't production's. */
export function e2eLinksAllowed(channel: string | null, apiUrl: string | null): boolean {
  if (channel === 'production') return false;
  if (!apiUrl || PRODUCTION_API.test(apiUrl.trim())) return false;
  return true;
}

const isString = (v: unknown): v is string => typeof v === 'string' && v !== '';

const BASE64URL = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_';

/** base64url (no padding) → text. Only letters, digits, - and _ survive iOS opening the link, which decodes some of a
 * %-encoded value on the way (seen: : , + arrive bare). Decoded by hand: the app's JavaScript engine has no atob. A
 * problem (in words) for anything that isn't base64url of UTF-8 text. */
function fromBase64Url(text: string): { text: string } | { problem: string } {
  const where = `auth (${text.length} characters)`;
  const bad = text.search(/[^A-Za-z0-9_-]/);
  if (bad >= 0) return { problem: `${where} isn't base64url: character ${bad + 1} is code ${text.charCodeAt(bad)}.` };
  if (text.length % 4 === 1) return { problem: `${where} isn't base64url: its length is wrong.` };
  let percent = '';
  for (let i = 0; i < text.length; i += 4) {
    const [a, b, c, d] = Array.from(text.slice(i, i + 4), (ch) => BASE64URL.indexOf(ch));
    const n = (a << 18) | (b << 12) | ((c ?? 0) << 6) | (d ?? 0);
    const bytes = [n >> 16, c === undefined ? -1 : (n >> 8) & 255, d === undefined ? -1 : n & 255];
    for (const byte of bytes) if (byte >= 0) percent += '%' + byte.toString(16).padStart(2, '0');
  }
  try {
    return { text: decodeURIComponent(percent) };
  } catch {
    return { problem: `${where} isn't base64url of UTF-8 text.` };
  }
}

/** The link's `auth` value (the sign-in response's JSON in base64url) as a sign-in response, or what's wrong with it in
 * words: which check failed, the length that arrived and the keys found, never the value (it holds tokens). */
function readE2eAuth(raw: string | string[] | undefined): { auth: AuthResponse } | { problem: string } {
  const encoded = Array.isArray(raw) ? raw[0] : raw;
  if (!encoded) return { problem: 'the link has no auth value.' };
  const decoded = fromBase64Url(encoded);
  if ('problem' in decoded) return decoded;
  const where = `auth (${encoded.length} characters)`;
  let value: unknown;
  try {
    value = JSON.parse(decoded.text);
  } catch {
    return { problem: `${where} isn't JSON.` };
  }
  if (typeof value !== 'object' || value === null) return { problem: `${where} isn't a JSON object.` };
  const keys = `keys: ${Object.keys(value).join(',')}.`;
  const { user, tokens } = value as { user?: unknown; tokens?: unknown };
  if (typeof user !== 'object' || user === null || !isString((user as { id?: unknown }).id)) {
    return { problem: `${where} has no user id; ${keys}` };
  }
  if (typeof tokens !== 'object' || tokens === null) return { problem: `${where} has no tokens; ${keys}` };
  const t = tokens as Record<string, unknown>;
  const missing = ['access', 'refresh', 'access_expires_at', 'refresh_expires_at'].find((k) => !isString(t[k]));
  if (missing) return { problem: `${where} is missing token ${missing}; ${keys}` };
  return { auth: value as AuthResponse };
}

/** The link's `auth` value as a sign-in response, or null unless it's a whole one (tokens and a user with an id). */
export function parseE2eAuth(raw: string | string[] | undefined): AuthResponse | null {
  const read = readE2eAuth(raw);
  return 'auth' in read ? read.auth : null;
}

/** Why the link's `auth` value isn't a whole sign-in response, for the screen to show; null when it is one. */
export function e2eAuthProblem(raw: string | string[] | undefined): string | null {
  const read = readE2eAuth(raw);
  return 'problem' in read ? read.problem : null;
}
