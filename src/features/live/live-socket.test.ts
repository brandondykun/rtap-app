import { refreshOnce, termsNeeded } from '@/lib/api/client';
import { getApiUrl, getLiveUrl } from '@/lib/api/config';
import { loadTokens } from '@/lib/api/tokens';
import { reportSuspect } from '@/lib/monitoring/sentry';

import { BACKOFF_MS, openLiveSocket, type SocketLike } from './live-socket';

jest.mock('@/lib/api/client', () => ({ refreshOnce: jest.fn(), termsNeeded: jest.fn() }));
jest.mock('@/lib/api/tokens', () => ({ loadTokens: jest.fn() }));
jest.mock('@/lib/api/config', () => ({ getApiUrl: jest.fn(), getLiveUrl: jest.fn(() => null) }));
jest.mock('@/lib/monitoring/sentry', () => ({ reportSuspect: jest.fn() }));

const mockLoadTokens = loadTokens as jest.MockedFunction<typeof loadTokens>;
const mockRefreshOnce = refreshOnce as jest.MockedFunction<typeof refreshOnce>;
const mockGetApiUrl = getApiUrl as jest.MockedFunction<typeof getApiUrl>;

class FakeSocket implements SocketLike {
  static OPEN = 1;
  readyState = 0;
  sent: string[] = [];
  closedWith: number | undefined | null = null;
  onopen: (() => void) | null = null;
  onmessage: ((event: { data: unknown }) => void) | null = null;
  onclose: ((event: { code?: number; reason?: string }) => void) | null = null;
  onerror: (() => void) | null = null;

  constructor(readonly url: string) {}

  send(data: string) {
    this.sent.push(data);
  }

  close(code?: number) {
    this.closedWith = code;
    this.readyState = 3;
  }

  // Test controls
  open() {
    this.readyState = 1;
    this.onopen?.();
  }

  receive(message: object) {
    this.onmessage?.({ data: JSON.stringify(message) });
  }

  drop(code?: number, reason = '') {
    this.readyState = 3;
    this.onclose?.({ code, reason });
  }
}

let sockets: FakeSocket[];
const createSocket = (url: string) => {
  const socket = new FakeSocket(url);
  sockets.push(socket);
  return socket;
};
const latest = () => sockets[sockets.length - 1];

const flush = () => new Promise((resolve) => setImmediate(resolve));

function tokens(access: string) {
  return { access, access_expires_at: '2099-01-01T00:00:00Z', refresh: 'r', refresh_expires_at: '2099-01-01T00:00:00Z' };
}

function open(extra: Partial<Parameters<typeof openLiveSocket>[0]> = {}) {
  const onMessage = jest.fn();
  const onFinalClose = jest.fn();
  const live = openLiveSocket({ missionId: 'm1', onMessage, onFinalClose, createSocket, ...extra });
  return { live, onMessage, onFinalClose };
}

/** Opens the latest socket and has the server answer with a snapshot (authenticated). */
function authenticate() {
  latest().open();
  latest().receive({ type: 'snapshot', members: [] });
}

const position = { type: 'position', lat: 1, lon: 2, heading: null, accuracy: 3, at: 4, source: 'live', ackStop: null } as const;

beforeEach(() => {
  jest.useFakeTimers({ doNotFake: ['nextTick', 'setImmediate'] });
  sockets = [];
  mockGetApiUrl.mockReturnValue('https://api.example.com');
  mockLoadTokens.mockResolvedValue(tokens('a1'));
  mockRefreshOnce.mockReset();
  (reportSuspect as jest.Mock).mockReset();
});

afterEach(() => {
  jest.useRealTimers();
});

describe('openLiveSocket', () => {
  // Locally the live server runs on its own port (the API's dev server can't hold websockets).
  it('connects to the live server URL when one is set', async () => {
    (getLiveUrl as jest.Mock).mockReturnValueOnce('http://192.168.1.5:8082');
    open();
    await flush();
    expect(latest().url).toBe('ws://192.168.1.5:8082/ws/v1/live/?mission=m1');
  });

  it('connects to the mission URL and sends auth first', async () => {
    open();
    await flush();
    expect(latest().url).toBe('wss://api.example.com/ws/v1/live/?mission=m1');
    latest().open();
    expect(latest().sent.map((s) => JSON.parse(s))).toEqual([{ type: 'auth', token: 'a1' }]);
  });

  it('passes parsed server messages on and ignores malformed ones', async () => {
    const { onMessage } = open();
    await flush();
    latest().open();
    latest().receive({ type: 'snapshot', members: [] });
    latest().onmessage?.({ data: 'garbage' });
    latest().receive({ type: 'gone', publicId: 'p1' });
    expect(onMessage.mock.calls).toEqual([[{ type: 'snapshot', members: [] }], [{ type: 'gone', publicId: 'p1' }]]);
  });

  it('send is false until authenticated, then sends the JSON', async () => {
    const { live } = open();
    expect(live.send(position)).toBe(false);
    await flush();
    expect(live.send(position)).toBe(false);
    latest().open();
    expect(live.send(position)).toBe(false);
    latest().receive({ type: 'snapshot', members: [] });
    expect(live.send(position)).toBe(true);
    expect(JSON.parse(latest().sent[1])).toEqual(position);
    latest().drop(1006);
    expect(live.send(position)).toBe(false);
  });

  it('reconnects after drops with the backoff 1, 2, 5, 10, 30, 30 s', async () => {
    open();
    await flush();
    expect(BACKOFF_MS).toEqual([1000, 2000, 5000, 10000, 30000]);
    for (const delay of [1000, 2000, 5000, 10000, 30000, 30000]) {
      const count = sockets.length;
      latest().drop(1006);
      jest.advanceTimersByTime(delay - 1);
      await flush();
      expect(sockets).toHaveLength(count);
      jest.advanceTimersByTime(1);
      await flush();
      expect(sockets).toHaveLength(count + 1);
    }
  });

  it.each([
    ['no code', undefined],
    ['1000 from the server', 1000],
    ['1006', 1006],
    ['internal_error', 1011],
    ['auth_timeout', 4006],
  ])('reconnects on %s', async (_label, code) => {
    const { onFinalClose } = open();
    await flush();
    latest().drop(code);
    jest.advanceTimersByTime(1000);
    await flush();
    expect(sockets).toHaveLength(2);
    expect(onFinalClose).not.toHaveBeenCalled();
  });

  it('resets the backoff once a connection authenticates', async () => {
    open();
    await flush();
    latest().drop(1006);
    jest.advanceTimersByTime(1000);
    await flush();
    latest().drop(1006);
    jest.advanceTimersByTime(2000);
    await flush();
    expect(sockets).toHaveLength(3);
    authenticate();
    latest().drop(1006);
    jest.advanceTimersByTime(1000);
    await flush();
    expect(sockets).toHaveLength(4);
  });

  it.each([
    [4002, 'session_revoked'],
    [4003, 'not_a_member'],
    [4004, 'subscription_required'],
    [4005, 'live_unavailable'],
  ])('stops on %i with %s', async (code, reason) => {
    const { onFinalClose } = open();
    await flush();
    authenticate();
    latest().drop(code, reason);
    jest.advanceTimersByTime(60_000);
    await flush();
    expect(sockets).toHaveLength(1);
    expect(onFinalClose).toHaveBeenCalledTimes(1);
    expect(onFinalClose).toHaveBeenCalledWith(reason);
  });

  it('a terms_needed close stops reconnecting and marks the account', async () => {
    const { onFinalClose } = open();
    await flush();
    authenticate();
    latest().drop(4009, 'terms_needed');
    jest.advanceTimersByTime(60_000);
    await flush();
    expect(sockets).toHaveLength(1);
    expect(termsNeeded).toHaveBeenCalledTimes(1);
    expect(onFinalClose).toHaveBeenCalledWith('terms_needed');
  });

  it('stops and reports on bad_message', async () => {
    const { onFinalClose } = open();
    await flush();
    authenticate();
    latest().drop(4007, 'bad_message');
    jest.advanceTimersByTime(60_000);
    await flush();
    expect(sockets).toHaveLength(1);
    expect(onFinalClose).toHaveBeenCalledWith('bad_message');
    expect(reportSuspect).toHaveBeenCalledTimes(1);
  });

  it('on token_invalid refreshes once and reconnects with the new token', async () => {
    const { onFinalClose } = open();
    await flush();
    latest().open();
    mockRefreshOnce.mockResolvedValue('ok');
    mockLoadTokens.mockResolvedValue(tokens('a2'));
    latest().drop(4001, 'token_invalid');
    await flush();
    expect(mockRefreshOnce).toHaveBeenCalledTimes(1);
    expect(sockets).toHaveLength(2);
    latest().open();
    expect(JSON.parse(latest().sent[0])).toEqual({ type: 'auth', token: 'a2' });
    expect(onFinalClose).not.toHaveBeenCalled();
  });

  it('gives up when token_invalid comes again right after the refresh', async () => {
    const { onFinalClose } = open();
    await flush();
    mockRefreshOnce.mockResolvedValue('ok');
    latest().open();
    latest().drop(4001);
    await flush();
    latest().open();
    latest().drop(4001);
    await flush();
    jest.advanceTimersByTime(60_000);
    await flush();
    expect(mockRefreshOnce).toHaveBeenCalledTimes(1);
    expect(sockets).toHaveLength(2);
    expect(onFinalClose).toHaveBeenCalledWith('token_invalid');
  });

  it('refreshes again for a token_invalid after a connection authenticated', async () => {
    const { onFinalClose } = open();
    await flush();
    mockRefreshOnce.mockResolvedValue('ok');
    latest().open();
    latest().drop(4001);
    await flush();
    authenticate();
    latest().drop(4001);
    await flush();
    expect(mockRefreshOnce).toHaveBeenCalledTimes(2);
    expect(sockets).toHaveLength(3);
    expect(onFinalClose).not.toHaveBeenCalled();
  });

  it('gives up when the refresh says the session ended', async () => {
    const { onFinalClose } = open();
    await flush();
    mockRefreshOnce.mockResolvedValue('ended');
    latest().drop(4001);
    await flush();
    jest.advanceTimersByTime(60_000);
    await flush();
    expect(sockets).toHaveLength(1);
    expect(onFinalClose).toHaveBeenCalledWith('token_invalid');
  });

  it('retries with the backoff when the refresh could not reach the server', async () => {
    const { onFinalClose } = open();
    await flush();
    mockRefreshOnce.mockResolvedValue('offline');
    latest().drop(4001);
    await flush();
    expect(sockets).toHaveLength(1);
    jest.advanceTimersByTime(1000);
    await flush();
    expect(sockets).toHaveLength(2);
    // Still not refreshed: the next token_invalid refreshes again instead of giving up.
    latest().drop(4001);
    await flush();
    expect(mockRefreshOnce).toHaveBeenCalledTimes(2);
    expect(onFinalClose).not.toHaveBeenCalled();
  });

  it('does not connect without a token', async () => {
    mockLoadTokens.mockResolvedValue(null);
    const { onFinalClose } = open();
    await flush();
    expect(sockets).toHaveLength(0);
    expect(onFinalClose).toHaveBeenCalledWith('token_invalid');
  });

  it('does not connect without an API URL', async () => {
    mockGetApiUrl.mockReturnValue(null);
    const { onFinalClose } = open();
    await flush();
    expect(sockets).toHaveLength(0);
    expect(onFinalClose).toHaveBeenCalledWith('live_unavailable');
  });

  it('close() closes the socket, never reconnects and never calls onFinalClose', async () => {
    const { live, onFinalClose } = open();
    await flush();
    authenticate();
    const socket = latest();
    live.close();
    expect(socket.closedWith).toBe(1000);
    socket.drop(1000);
    jest.advanceTimersByTime(60_000);
    await flush();
    expect(sockets).toHaveLength(1);
    expect(onFinalClose).not.toHaveBeenCalled();
    expect(live.send(position)).toBe(false);
  });

  it('close() cancels a pending reconnect', async () => {
    const { live } = open();
    await flush();
    latest().drop(1006);
    live.close();
    jest.advanceTimersByTime(60_000);
    await flush();
    expect(sockets).toHaveLength(1);
  });

  it('close() before the token loads never opens a socket', async () => {
    const { live, onFinalClose } = open();
    live.close();
    await flush();
    expect(sockets).toHaveLength(0);
    expect(onFinalClose).not.toHaveBeenCalled();
  });

  it('close() during a refresh never reconnects', async () => {
    let resolve: (value: 'ok') => void = () => {};
    mockRefreshOnce.mockReturnValue(new Promise((r) => (resolve = r)));
    const { live, onFinalClose } = open();
    await flush();
    latest().drop(4001);
    await flush();
    live.close();
    resolve('ok');
    await flush();
    expect(sockets).toHaveLength(1);
    expect(onFinalClose).not.toHaveBeenCalled();
  });
});
