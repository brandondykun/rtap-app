import { ACCOUNTS_UNAVAILABLE } from './config';

/** The exact copy shown whenever the API can't be reached. */
export const NO_CONNECTION = 'No connection. Try again when you have signal.';

/** Thrown by the client when a request can't go out: no network, or a needed refresh couldn't reach the server. */
export class OfflineError extends Error {
  constructor() {
    super('offline');
    this.name = 'OfflineError';
  }
}

/**
 * Thrown by the client when a needed refresh reached the server but it didn't answer properly (5xx, a proxy page): the
 * server is at fault, not the connection, and the session is kept.
 */
export class ServerError extends Error {
  constructor(readonly status: number) {
    super(`server error ${status}`);
    this.name = 'ServerError';
  }
}

/** Thrown by the client when this build has no `EXPO_PUBLIC_API_URL`. */
export class UnavailableError extends Error {
  constructor() {
    super('accounts unavailable');
    this.name = 'UnavailableError';
  }
}

export type ApiFailure =
  | { kind: 'offline' }
  | { kind: 'unavailable' }
  | { kind: 'rate_limited'; waitSeconds: number }
  | { kind: 'api'; status: number; code: string; detail: string; fields: Record<string, string[]>; data?: unknown };

const GENERIC_DETAIL = 'Something went wrong. Try again.';
/** The server answered but not properly (5xx, a proxy page): not the phone's connection. */
export const SERVER_DETAIL = "The server isn't answering properly right now. Try again in a few minutes.";
const DEFAULT_WAIT_SECONDS = 60;

const isRecord = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);

/** Field errors as `{ field: [messages] }`; nested serializers become dotted keys (`profile.callsign`). */
function flattenFields(raw: unknown, prefix = ''): Record<string, string[]> {
  if (!isRecord(raw)) return {};
  const out: Record<string, string[]> = {};
  for (const [key, value] of Object.entries(raw)) {
    const name = prefix ? `${prefix}.${key}` : key;
    if (typeof value === 'string') out[name] = [value];
    else if (Array.isArray(value)) {
      const messages = value.filter((m): m is string => typeof m === 'string');
      if (messages.length) out[name] = messages;
    } else Object.assign(out, flattenFields(value, name));
  }
  return out;
}

function waitSeconds(body: unknown, response?: Response): number {
  const fromData = isRecord(body) && isRecord(body.data) ? body.data.retry_after : undefined;
  if (typeof fromData === 'number' && fromData >= 0) return Math.ceil(fromData);
  const header = Number(response?.headers.get('Retry-After'));
  if (Number.isFinite(header) && header >= 0) return Math.ceil(header);
  return DEFAULT_WAIT_SECONDS;
}

/**
 * expo/fetch's error for a request that couldn't be sent (no network, host unreachable, aborted). Its class isn't
 * exported and sets no name, but every message starts with this prefix (expo/src/winter/fetch/FetchErrors.ts).
 */
const isFetchError = (e: unknown) => e instanceof Error && e.message.startsWith('fetch failed: ');

/**
 * Turns what a call produced into one failure: a thrown error (network, offline, unavailable), or the error body
 * `openapi-fetch` returned with its `response`. The API's error shape is `{ code, detail, fields?, data? }`.
 */
export function toFailure(error: unknown, response?: Response): ApiFailure {
  if (error instanceof UnavailableError) return { kind: 'unavailable' };
  // A request that couldn't go out: expo/fetch (the app's global fetch) throws a FetchError; React Native's own fetch a
  // TypeError.
  if (error instanceof OfflineError || error instanceof TypeError || isFetchError(error)) return { kind: 'offline' };
  // Reached, but it failed: the server's fault (worded as such), never "No connection".
  if (error instanceof ServerError) return { kind: 'api', status: error.status, code: 'unknown', detail: SERVER_DETAIL, fields: {} };
  if (response?.status === 429) return { kind: 'rate_limited', waitSeconds: waitSeconds(error, response) };
  const status = response?.status ?? 0;
  if (isRecord(error) && typeof error.code === 'string' && typeof error.detail === 'string') {
    const failure: ApiFailure = { kind: 'api', status, code: error.code, detail: error.detail, fields: flattenFields(error.fields) };
    if (error.data !== undefined) failure.data = error.data;
    return failure;
  }
  return { kind: 'api', status, code: 'unknown', detail: status >= 500 ? SERVER_DETAIL : GENERIC_DETAIL, fields: {} };
}

/** The one line to show for a failure. Field errors are shown by the form beside each field. */
export function failureMessage(f: ApiFailure): string {
  switch (f.kind) {
    case 'offline':
      return NO_CONNECTION;
    case 'unavailable':
      return ACCOUNTS_UNAVAILABLE;
    case 'rate_limited':
      return `Too many tries. Wait ${f.waitSeconds} s.`;
    case 'api':
      return f.detail;
  }
}
