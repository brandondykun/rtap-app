import createClient from 'openapi-fetch';

import { getApiUrl } from './config';
import { OfflineError, ServerError, UnavailableError } from './errors';
import type { paths } from './schema';
import { clearTokens, loadTokens, migrateTokenAccessibility, saveTokens, type TokenPair } from './tokens';

/** How the shared refresh ended: a new pair saved, the session over (401), or the server not reached. */
/** `server_error`: the server was reached but didn't answer properly (a 5xx, 429 or a proxy page); the session is kept. */
export type RefreshResult = 'ok' | 'ended' | 'offline' | 'server_error';

/** Refresh this long before the access token expires, so it doesn't expire on the way to the server. */
const EXPIRY_MARGIN_MS = 30_000;
const REFRESH_PATH = '/api/v1/auth/refresh/';
// openapi-fetch needs an absolute base to build each Request. Without an API URL no request is sent (see authFetch).
const BASE_URL = getApiUrl() ?? 'http://accounts-unavailable.invalid';

let sessionEndedHandler: (() => void) | null = null;

/**
 * Registers what happens when the server ends the session (a 401 from refresh). The account store registers its
 * `sessionEnded`; src/lib can't import stores. The client has already cleared the tokens by then.
 */
export function onSessionEnded(handler: (() => void) | null): void {
  sessionEndedHandler = handler;
}

let termsNeededHandler: (() => void) | null = null;

/**
 * Registers what happens when the server says the account is behind on the Terms (a 403 `terms_needed`, or the live
 * socket's 4009 close). The account store registers its `markNeedsTerms`; src/lib can't import stores.
 */
export function onTermsNeeded(handler: (() => void) | null): void {
  termsNeededHandler = handler;
}

/** Tells the registered handler the server wants the Terms agreed. */
export function termsNeeded(): void {
  termsNeededHandler?.();
}

/**
 * Reads a copy of a 403's body (the caller still gets the response unread): `terms_needed` calls the handler, unless an
 * agreement was recorded since the request was sent (`agreedBefore`, the count then), and tells the refusal listeners.
 */
async function checkTermsNeeded(response: Response, agreedBefore: number): Promise<void> {
  let body: unknown;
  try {
    body = await response.clone().json();
  } catch {
    return; // Not JSON: not ours.
  }
  if (typeof body !== 'object' || body === null || (body as { code?: unknown }).code !== 'terms_needed') return;
  if (agreements === agreedBefore) termsNeeded();
  termsRefusedHandlers.forEach((handler) => handler());
}

/**
 * Counts the account's agreements to the Terms the server recorded, so an answer to a request sent before one (a
 * `terms_needed` refusal, or a `me/` still saying behind) can tell it's older news and not undo it.
 */
let agreements = 0;
export const termsAgreementCount = (): number => agreements;
/** The server recorded the account's agreement (the agree call's success). */
export function termsAgreed(): void {
  agreements += 1;
}

const termsRefusedHandlers = new Set<() => void>();

/**
 * Registers what happens on every 403 `terms_needed` (proof the server is reachable and still counts the account
 * behind), and returns the call that removes it: a waiting agreement goes then. A handler must not loop through the
 * client.
 */
export function onTermsRefused(handler: () => void): () => void {
  termsRefusedHandlers.add(handler);
  return () => {
    termsRefusedHandlers.delete(handler);
  };
}

const requestSucceededHandlers = new Set<() => void>();

/**
 * Registers what happens after a signed-in request got a successful answer (proof the server is reachable), and returns
 * the call that removes it. The callsign flush and the owed live DELETE register here; src/lib can't import them. A
 * handler must not loop through the client.
 */
export function onRequestSucceeded(handler: () => void): () => void {
  requestSucceededHandlers.add(handler);
  return () => {
    requestSucceededHandlers.delete(handler);
  };
}

function requestSucceeded(): void {
  requestSucceededHandlers.forEach((handler) => handler());
}

const isExpiring = (tokens: TokenPair) => Date.parse(tokens.access_expires_at) - EXPIRY_MARGIN_MS <= Date.now();

/** Refresh goes around the auth middleware: no bearer header, no refresh of its own. */
const plain = createClient<paths>({ baseUrl: BASE_URL, fetch: (request) => globalThis.fetch(request) });

let inflight: Promise<RefreshResult> | null = null;
/** The status of the last refresh the server answered improperly, for the error it causes. */
let lastServerStatus = 0;
/** Bumped whenever the tokens are forgotten, so a refresh that was already out never saves its pair afterwards. */
let epoch = 0;

/**
 * Forgets the session on this phone: clears the tokens, and makes any refresh still out discard its answer. Use this,
 * not `clearTokens`, everywhere outside the client.
 */
export async function forgetTokens(): Promise<void> {
  epoch += 1;
  await clearTokens();
}

/**
 * Tells the server to end the session, best-effort and without waiting on anything: the given access token is sent
 * as is, never refreshed, and every failure (offline, hanging, expired token) is ignored. An unended session still
 * ends on the server when its refresh token expires.
 */
export function logout(access: string): void {
  if (!getApiUrl()) return;
  void plain.POST('/api/v1/auth/logout/', { headers: { Authorization: `Bearer ${access}` } }).catch(() => {});
}

/** Held while a token migration rewrites the stored pair: a refresh waits for it, so it can't be overwritten by it. */
let migration: Promise<void> | null = null;

/** Runs the one-time token re-save with no refresh out and none starting until it is done. Never throws. */
export async function migrateTokens(): Promise<void> {
  while (inflight) await inflight.catch(() => {});
  migration = migrateTokenAccessibility().finally(() => {
    migration = null;
  });
  await migration;
}

async function runRefresh(): Promise<RefreshResult> {
  while (migration) await migration;
  if (!getApiUrl()) return 'offline';
  const startEpoch = epoch;
  const sent = await loadTokens();
  if (!sent) return 'ended';
  // A network failure means the answer was lost on the way or never sent. The old refresh token is kept: the server
  // accepts a retry of it for a grace period even if it did rotate.
  const result = await plain.POST(REFRESH_PATH, { body: { refresh: sent.refresh } }).catch(() => null);
  if (!result) return 'offline';
  // Signed out (or in as someone else) while the refresh was out: never overwrite or end that newer state.
  const current = await loadTokens();
  // Checked last, right before acting: nothing may be saved or ended once the tokens were forgotten.
  if (epoch !== startEpoch) return 'ended';
  if (current?.refresh !== sent.refresh) return current ? 'ok' : 'ended';
  if (result.response.status === 401) {
    await forgetTokens().catch(() => {});
    sessionEndedHandler?.();
    return 'ended';
  }
  // Any other failure (5xx, 429, a proxy page) is the server not answering properly: keep the session.
  if (!result.data) {
    lastServerStatus = result.response.status;
    return 'server_error';
  }
  try {
    await saveTokens(result.data);
  } catch {
    // Not saved: the old refresh token is still stored, and a retry of it within the grace gets a working pair.
    return 'offline';
  }
  return 'ok';
}

/**
 * Refreshes the access token, sharing one in-flight refresh between every caller. Only a 401 from the server ends the
 * session (`'ended'`, after clearing the tokens and calling the session-ended handler); anything else keeps it.
 */
export function refreshOnce(): Promise<RefreshResult> {
  inflight ??= runRefresh().finally(() => {
    inflight = null;
  });
  return inflight;
}

/** Refreshes unless someone else already replaced the pair this caller saw. */
async function refreshIfStale(seen: TokenPair): Promise<RefreshResult> {
  if (inflight) return inflight;
  const current = await loadTokens();
  if (!current) return 'ended';
  if (current.access !== seen.access) return 'ok';
  return refreshOnce();
}

function send(request: Request, tokens: TokenPair | null): Promise<Response> {
  if (tokens) request.headers.set('Authorization', `Bearer ${tokens.access}`);
  else request.headers.delete('Authorization');
  return globalThis.fetch(request);
}

/**
 * Every API request: adds the bearer token, refreshes first when it has expired (or is about to), and on a 401
 * refreshes and retries once. Network failures throw (expo/fetch's FetchError, React Native fetch's TypeError, or OfflineError when the needed
 * refresh couldn't reach the server); no API URL throws UnavailableError before anything is sent.
 */
async function authFetch(request: Request): Promise<Response> {
  const agreedBefore = agreements;
  const response = await sendAuthorized(request);
  if (response.status === 403) await checkTermsNeeded(response, agreedBefore);
  return response;
}

async function sendAuthorized(request: Request): Promise<Response> {
  if (!getApiUrl()) throw new UnavailableError();
  // Kept unsent for the retry: a request's body can only be read once.
  const retry = request.clone();
  let tokens = await loadTokens();
  // None stored while a refresh or the migration re-saves the pair (each entry is deleted, then set): read again once
  // it's done, rather than send without the session (a 401 that looks like being signed out).
  while (!tokens && (inflight || migration)) {
    await (inflight ?? migration)?.catch(() => {});
    tokens = await loadTokens();
  }
  if (tokens && isExpiring(tokens)) {
    const refreshed = await refreshIfStale(tokens);
    if (refreshed === 'offline') throw new OfflineError();
    if (refreshed === 'server_error') throw new ServerError(lastServerStatus);
    tokens = await loadTokens();
  }
  const response = await send(request, tokens);
  if (response.ok && tokens) requestSucceeded();
  if (response.status !== 401 || !tokens) return response;

  const refreshed = await refreshIfStale(tokens);
  if (refreshed === 'offline') throw new OfflineError();
  if (refreshed === 'server_error') throw new ServerError(lastServerStatus);
  if (refreshed === 'ended') return response;
  const second = await send(retry, await loadTokens());
  if (second.ok) requestSucceeded();
  return second;
}

/** The typed API client. Every request carries the session's bearer token when there is one. */
export const api = createClient<paths>({ baseUrl: BASE_URL, fetch: authFetch });
