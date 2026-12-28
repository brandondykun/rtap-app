import createClient from 'openapi-fetch';

import type { components, paths } from '@/lib/api/schema';

type AuthResponse = components['schemas']['AuthResponse'];

/**
 * Maestro's sign-in link (`<scheme>://e2e-sign-in?refresh=…`): a test run signs a test user in on staging from its
 * script (a session of its own) and opens this link with that session's refresh token; the app trades it for a pair of
 * its own and reads the account, so a flow that only needs to start signed in skips the Sign in screen. Only the refresh
 * token rides in the link: iOS cuts a link off at about 2048 characters, and the whole sign-in response is longer. The real Sign in screen keeps its own flows. Never on the production channel or against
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

const JWT = /^[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+$/;

/** The link's `refresh` value, or what's wrong with it in words (the length that arrived, never the value). */
export function readE2eRefresh(raw: string | string[] | undefined): { refresh: string } | { problem: string } {
  const refresh = Array.isArray(raw) ? raw[0] : raw;
  if (!refresh) return { problem: 'the link has no refresh token.' };
  if (!JWT.test(refresh)) return { problem: `refresh (${refresh.length} characters) isn't a token.` };
  return { refresh };
}

/**
 * The sign-in the link stands for: the refresh token traded for a new pair (`auth/refresh/`), then the account read
 * with it (`me/`), as `auth/login/` would answer. Straight to the server, around the session client (nothing is stored
 * until `afterSignIn`). Throws an error that says which step failed, with its status, never a token.
 */
export async function fetchE2eSession(refresh: string, apiUrl: string): Promise<AuthResponse> {
  const client = createClient<paths>({ baseUrl: apiUrl, fetch: (request) => globalThis.fetch(request) });
  const step = async <T>(name: string, send: () => Promise<{ data?: T; response: Response }>): Promise<T> => {
    let result: { data?: T; response: Response };
    try {
      result = await send();
    } catch (e) {
      throw new Error(`${name} failed: ${e instanceof Error ? e.message : String(e)}`);
    }
    if (!result.response.ok || !result.data) throw new Error(`${name} answered ${result.response.status}.`);
    return result.data;
  };
  const tokens = await step('the refresh', () => client.POST('/api/v1/auth/refresh/', { body: { refresh } }));
  const user = await step('me/', () =>
    client.GET('/api/v1/me/', { headers: { Authorization: `Bearer ${tokens.access}` } }),
  );
  return { user, tokens };
}
