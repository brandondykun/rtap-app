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

/** The link's `auth` value as a sign-in response, or null unless it's a whole one (tokens and a user with an id). */
export function parseE2eAuth(raw: string | string[] | undefined): AuthResponse | null {
  const text = Array.isArray(raw) ? raw[0] : raw;
  if (!text) return null;
  let value: unknown;
  try {
    value = JSON.parse(text);
  } catch {
    return null;
  }
  if (typeof value !== 'object' || value === null) return null;
  const { user, tokens } = value as { user?: unknown; tokens?: unknown };
  if (typeof user !== 'object' || user === null || !isString((user as { id?: unknown }).id)) return null;
  if (typeof tokens !== 'object' || tokens === null) return null;
  const t = tokens as Record<string, unknown>;
  if (!['access', 'refresh', 'access_expires_at', 'refresh_expires_at'].every((k) => isString(t[k]))) return null;
  return value as AuthResponse;
}
