import { refreshOnce, termsNeeded } from '@/lib/api/client';
import { getApiUrl, getLiveUrl } from '@/lib/api/config';
import { loadTokens } from '@/lib/api/tokens';
import { reportSuspect } from '@/lib/monitoring/sentry';

import { type ClientMessage, closeReasonOf, type CloseReason, liveUrl, parseServerMessage, type ServerMessage } from './protocol';

/** Waits before each reconnect after a drop; the last repeats. Reset once a connection authenticates. */
export const BACKOFF_MS = [1000, 2000, 5000, 10000, 30000] as const;

const OPEN = 1;
const NORMAL_CLOSURE = 1000;

/** The part of WebSocket the client uses, so tests can pass a fake. */
export type SocketLike = {
  readonly readyState: number;
  send(data: string): void;
  close(code?: number, reason?: string): void;
  onopen: ((event?: unknown) => void) | null;
  onmessage: ((event: { data: unknown }) => void) | null;
  onclose: ((event: { code?: number; reason?: string }) => void) | null;
  onerror: ((event?: unknown) => void) | null;
};

/** The reasons the client stops for good: `token_invalid` once a refresh didn't help, or the server refused access. */
export type FinalCloseReason = Extract<
  CloseReason,
  'token_invalid' | 'session_revoked' | 'not_a_member' | 'subscription_required' | 'mission_not_running' | 'live_unavailable' | 'bad_message' | 'terms_needed'
>;

export type LiveSocketOptions = {
  missionId: string;
  onMessage: (message: ServerMessage) => void;
  /** The client stopped and won't reconnect. Never called after `close()`. */
  onFinalClose: (reason: FinalCloseReason) => void;
  createSocket?: (url: string) => SocketLike;
};

export type LiveSocket = {
  /** Sends when connected and authenticated; false otherwise (nothing is queued). */
  send(message: ClientMessage): boolean;
  /** Closes for good: never reconnects and never calls `onFinalClose`. */
  close(): void;
};

const STOP_REASONS: ReadonlySet<CloseReason> = new Set(['session_revoked', 'not_a_member', 'subscription_required', 'mission_not_running', 'live_unavailable', 'terms_needed']);

const defaultCreateSocket = (url: string): SocketLike => new WebSocket(url) as unknown as SocketLike;

/**
 * Connects to a mission's live socket and keeps it connected: authenticates first, reconnects with `BACKOFF_MS` after
 * drops, `internal_error` and `auth_timeout`, refreshes the access token once on `token_invalid`, and stops (calling
 * `onFinalClose`) when the server refuses access.
 */
export function openLiveSocket({ missionId, onMessage, onFinalClose, createSocket = defaultCreateSocket }: LiveSocketOptions): LiveSocket {
  let socket: SocketLike | null = null;
  let authenticated = false;
  let stopped = false;
  let attempt = 0;
  let timer: ReturnType<typeof setTimeout> | null = null;
  /** A refresh was done for token_invalid and no connection has authenticated since. */
  let refreshed = false;

  const finish = (reason: FinalCloseReason) => {
    if (stopped) return;
    stopped = true;
    onFinalClose(reason);
  };

  const scheduleReconnect = () => {
    const delay = BACKOFF_MS[Math.min(attempt, BACKOFF_MS.length - 1)];
    attempt += 1;
    timer = setTimeout(() => {
      timer = null;
      void connect();
    }, delay);
  };

  const handleClose = async (code: number | undefined) => {
    socket = null;
    authenticated = false;
    if (stopped) return;
    const reason = code === undefined ? null : closeReasonOf(code);
    if (reason === 'token_invalid') {
      if (refreshed) return finish('token_invalid');
      const result = await refreshOnce();
      if (stopped) return;
      if (result === 'ended') return finish('token_invalid');
      if (result === 'offline' || result === 'server_error') return scheduleReconnect();
      refreshed = true;
      return void connect();
    }
    if (reason === 'bad_message') {
      // The server refused something this client sent: a bug here, not a network problem.
      reportSuspect('[live] socket closed with bad_message', { missionId });
      return finish('bad_message');
    }
    if (reason === 'terms_needed') termsNeeded();
    if (reason && STOP_REASONS.has(reason)) return finish(reason as FinalCloseReason);
    // internal_error, auth_timeout, or a plain drop.
    scheduleReconnect();
  };

  const connect = async () => {
    const apiUrl = getLiveUrl() ?? getApiUrl();
    if (!apiUrl) return finish('live_unavailable');
    const tokens = await loadTokens();
    if (stopped) return;
    if (!tokens) return finish('token_invalid');

    const current = createSocket(liveUrl(apiUrl, missionId));
    socket = current;
    current.onopen = () => {
      if (socket !== current || stopped) return;
      current.send(JSON.stringify({ type: 'auth', token: tokens.access } satisfies ClientMessage));
    };
    current.onmessage = (event) => {
      if (socket !== current || stopped) return;
      if (!authenticated) {
        // The server only sends anything once auth succeeded.
        authenticated = true;
        attempt = 0;
        refreshed = false;
      }
      const message = typeof event.data === 'string' ? parseServerMessage(event.data) : null;
      if (message) onMessage(message);
    };
    current.onclose = (event) => {
      if (socket !== current) return;
      void handleClose(event?.code);
    };
    // A failed connection is followed by close, which handles the retry.
    current.onerror = () => {};
  };

  void connect();

  return {
    send(message) {
      if (stopped || !socket || !authenticated || socket.readyState !== OPEN) return false;
      socket.send(JSON.stringify(message));
      return true;
    },
    close() {
      stopped = true;
      if (timer) clearTimeout(timer);
      timer = null;
      const current = socket;
      socket = null;
      authenticated = false;
      current?.close(NORMAL_CLOSURE);
    },
  };
}
