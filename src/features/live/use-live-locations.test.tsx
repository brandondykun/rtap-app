import { act, renderHook } from '@testing-library/react-native';
import { AppState, type AppStateStatus } from 'react-native';

import type { MissionRole } from '@/features/sharing/roles';
import { api } from '@/lib/api/client';
import { DEFAULT_ACCOUNT, useAccount } from '@/stores/account';
import { INITIAL_PRESENCE, usePresence, type SelfPosition } from '@/stores/presence';
import { DEFAULT_SETTINGS, useSettings } from '@/stores/settings';
import { INITIAL_TEAMMATES, useTeammates } from '@/stores/teammates';

import type { LiveSocketOptions } from './live-socket';
import type { ClientMessage, ServerMember, ServerMessage } from './protocol';
import { setSharing } from './sharing-switch';
import { useLiveLocations } from './use-live-locations';

const mockState = { role: 'member' as MissionRole, lapsed: false, synced: true, focused: true };

jest.mock('@/features/sharing/use-mission-access', () => ({
  useMissionAccess: () => ({ role: mockState.role, viewOnly: false, canInvite: false }),
  useLapsed: () => mockState.lapsed,
}));
jest.mock('@/lib/db/command-context-provider', () => ({ useCommandContext: () => ({ synced: mockState.synced }) }));
jest.mock('expo-router', () => ({ useIsFocused: () => mockState.focused }));

/** A stand-in for the live socket: records what's sent and lets a test play the server. */
type FakeLive = {
  options: LiveSocketOptions;
  sent: ClientMessage[];
  /** Whether send succeeds (the socket has authenticated). */
  authed: boolean;
  closed: boolean;
  receive(message: ServerMessage): void;
};
const mockSockets: FakeLive[] = [];
jest.mock('./live-socket', () => ({
  openLiveSocket: (options: LiveSocketOptions) => {
    const live: FakeLive = {
      options,
      sent: [],
      authed: false,
      closed: false,
      receive(message) {
        live.authed = true;
        options.onMessage(message);
      },
    };
    mockSockets.push(live);
    return {
      send: (m: ClientMessage) => {
        if (live.closed || !live.authed) return false;
        live.sent.push(m);
        return true;
      },
      close: () => {
        live.closed = true;
      },
    };
  },
}));

jest.mock('@/lib/api/client', () => ({ ...jest.requireActual('@/lib/api/client'), api: { DELETE: jest.fn() } }));
const mockDelete = api.DELETE as jest.Mock;

const MISSION = 'm-1';
const user = (over: { public_id?: string; live_locations?: boolean } = {}) => ({
  id: '6f1c1f9e-6b3c-4c8e-9f27-2d6f0c0a1b2c',
  email: 'viper1@ridgeline.team',
  email_confirmed: true,
  public_id: 'VPR123',
  date_joined: '2026-11-19T00:00:00Z',
  subscription: null,
  subscription_ended_at: null,
  live_locations: true,
  ...over,
});

const mate = (publicId: string): ServerMember => ({ publicId, lat: 45.1, lon: -75.1, heading: 10, accuracy: 4, ageMs: 1000 });
const fix = (over: Partial<SelfPosition> = {}): SelfPosition => ({ position: { lat: 45, lon: -75 }, accuracyM: 5, timestamp: Date.now(), ...over });

let appStateCb: ((s: AppStateStatus) => void) | null = null;
const latest = () => mockSockets[mockSockets.length - 1];
const positionsSent = (live: FakeLive) => live.sent.filter((m) => m.type === 'position');
const flush = () => act(async () => {});

const response = (status: number, body?: object) =>
  body ? { error: body, response: new Response(JSON.stringify(body), { status }) } : { data: undefined, response: new Response(null, { status }) };

beforeEach(() => {
  jest.useFakeTimers({ now: 1_700_000_000_000 });
  mockSockets.length = 0;
  Object.assign(mockState, { role: 'member', lapsed: false, synced: true, focused: true });
  mockDelete.mockReset().mockResolvedValue(response(204));
  appStateCb = null;
  Object.defineProperty(AppState, 'currentState', { value: 'active', configurable: true, writable: true });
  jest.spyOn(AppState, 'addEventListener').mockImplementation((_t, cb) => {
    appStateCb = cb as (s: AppStateStatus) => void;
    return { remove: () => (appStateCb = null) } as never;
  });
  useSettings.setState(DEFAULT_SETTINGS);
  useAccount.setState({ ...DEFAULT_ACCOUNT, user: user() });
  usePresence.setState(INITIAL_PRESENCE);
  useTeammates.setState(INITIAL_TEAMMATES);
});
afterEach(() => {
  jest.useRealTimers();
  jest.restoreAllMocks();
});

const render = () => renderHook(({ missionId }: { missionId: string }) => useLiveLocations(missionId), { initialProps: { missionId: MISSION } });

describe('useLiveLocations: when it connects', () => {
  it('connects on a shared mission the user owns or is a member of', async () => {
    await render();
    expect(mockSockets).toHaveLength(1);
    expect(latest().options.missionId).toBe(MISSION);
    mockState.role = 'owner';
    await render();
    expect(mockSockets).toHaveLength(2);
  });

  it.each<[string, () => void]>([
    ['a local mission', () => (mockState.role = 'local')],
    ['a mission the user is leaving', () => (mockState.role = 'departing')],
    ['a lapsed subscription', () => (mockState.lapsed = true)],
    ['a file that does not sync', () => (mockState.synced = false)],
    ['signed out', () => useAccount.setState({ user: null })],
    ['live locations off on the server', () => useAccount.setState({ user: user({ live_locations: false }) })],
    ['the map not on top', () => (mockState.focused = false)],
  ])('opens no socket for %s', async (_name, arrange) => {
    arrange();
    await render();
    expect(mockSockets).toHaveLength(0);
  });

  it('closes in the background, clearing teammates, and reopens when active', async () => {
    await render();
    const first = latest();
    await act(async () => first.receive({ type: 'snapshot', members: [mate('AAA111'), mate('BBB222')] }));
    expect(Object.keys(useTeammates.getState().byPublicId)).toEqual(['AAA111', 'BBB222']);

    await act(async () => appStateCb?.('background'));
    expect(first.closed).toBe(true);
    expect(useTeammates.getState().byPublicId).toEqual({});

    await act(async () => appStateCb?.('active'));
    expect(mockSockets).toHaveLength(2);
    // The new snapshot replaces: whoever went while away isn't left over.
    await act(async () => latest().receive({ type: 'snapshot', members: [mate('BBB222')] }));
    expect(Object.keys(useTeammates.getState().byPublicId)).toEqual(['BBB222']);
  });

  it('applies position and gone messages', async () => {
    await render();
    await act(async () => latest().receive({ type: 'snapshot', members: [mate('AAA111')] }));
    await act(async () => latest().receive({ type: 'position', ...mate('BBB222'), lat: 46 }));
    expect(useTeammates.getState().byPublicId.BBB222.lat).toBe(46);
    await act(async () => latest().receive({ type: 'gone', publicId: 'AAA111' }));
    expect(Object.keys(useTeammates.getState().byPublicId)).toEqual(['BBB222']);
  });

  it('on a final close (not_a_member) clears teammates and does not reopen', async () => {
    await render();
    await act(async () => latest().receive({ type: 'snapshot', members: [mate('AAA111')] }));
    await act(async () => latest().options.onFinalClose('not_a_member'));
    expect(useTeammates.getState().byPublicId).toEqual({});
    await act(async () => jest.advanceTimersByTime(120_000));
    await act(async () => usePresence.getState().setSelfPosition(fix()));
    expect(mockSockets).toHaveLength(1);
  });

  it('clears teammates and opens the new mission when the mission changes', async () => {
    const hook = await render();
    const first = latest();
    await act(async () => first.receive({ type: 'snapshot', members: [mate('AAA111')] }));
    await hook.rerender({ missionId: 'm-2' });
    expect(first.closed).toBe(true);
    expect(useTeammates.getState().byPublicId).toEqual({});
    expect(latest().options.missionId).toBe('m-2');
  });

  it('closes and clears on sign out and on an account switch', async () => {
    await render();
    const first = latest();
    await act(async () => first.receive({ type: 'snapshot', members: [mate('AAA111')] }));
    await act(async () => useAccount.setState({ user: user({ public_id: 'OTH999' }) }));
    expect(first.closed).toBe(true);
    expect(useTeammates.getState().byPublicId).toEqual({});
    const second = latest();
    expect(second).not.toBe(first);
    await act(async () => second.receive({ type: 'snapshot', members: [mate('AAA111')] }));
    await act(async () => useAccount.setState({ user: null }));
    expect(second.closed).toBe(true);
    expect(useTeammates.getState().byPublicId).toEqual({});
    expect(mockSockets).toHaveLength(2);
  });
});

describe('useLiveLocations: what it sends', () => {
  it('sends the current fix once the snapshot arrives, with the compass heading', async () => {
    usePresence.setState({ selfPosition: fix(), selfHeading: 123 });
    await render();
    await act(async () => latest().receive({ type: 'snapshot', members: [] }));
    expect(positionsSent(latest())).toEqual([{ type: 'position', lat: 45, lon: -75, heading: 123, accuracy: 5, at: 1_700_000_000_000 }]);
  });

  it('follows the send policy for new fixes, and keeps a still phone fresh every 15 s', async () => {
    usePresence.setState({ selfPosition: fix(), selfHeading: null });
    await render();
    const live = latest();
    await act(async () => live.receive({ type: 'snapshot', members: [] }));
    // 1 s later, 50 m away: too soon.
    await act(async () => {
      jest.advanceTimersByTime(1000);
      usePresence.getState().setSelfPosition(fix({ position: { lat: 45.0005, lon: -75 } }));
    });
    expect(positionsSent(live)).toHaveLength(1);
    // Sent once 2 s have passed.
    await act(async () => jest.advanceTimersByTime(1000));
    expect(positionsSent(live)).toHaveLength(2);
    // Still: the same place, a new fix every few seconds.
    const stillFixes = setInterval(() => usePresence.getState().setSelfPosition(fix({ position: { lat: 45.0005, lon: -75 } })), 5000);
    // Still: nothing until 15 s.
    await act(async () => jest.advanceTimersByTime(13_000));
    expect(positionsSent(live)).toHaveLength(2);
    await act(async () => jest.advanceTimersByTime(2000));
    expect(positionsSent(live)).toHaveLength(3);
    clearInterval(stillFixes);
  });

  it('stops sending when GPS stops, so teammates see the position age, and resumes with a fresh fix', async () => {
    usePresence.setState({ selfPosition: fix(), selfHeading: null });
    await render();
    const live = latest();
    await act(async () => live.receive({ type: 'snapshot', members: [] }));
    expect(positionsSent(live)).toHaveLength(1);
    // No new fix for 20 s, then 30 s: nothing at the 15 s or 30 s marks.
    await act(async () => jest.advanceTimersByTime(20_000));
    expect(positionsSent(live)).toHaveLength(1);
    await act(async () => jest.advanceTimersByTime(10_000));
    expect(positionsSent(live)).toHaveLength(1);
    await act(async () => usePresence.getState().setSelfPosition(fix()));
    expect(positionsSent(live)).toHaveLength(2);
    expect(positionsSent(live)[1]).toMatchObject({ at: Date.now() });
  });

  it('switching to a manual position sends stop once, and back to GPS resumes with the next fix', async () => {
    usePresence.setState({ selfPosition: fix(), selfHeading: null });
    await render();
    const live = latest();
    await act(async () => live.receive({ type: 'snapshot', members: [] }));
    expect(live.sent.map((m) => m.type)).toEqual(['position']);
    await act(async () => usePresence.getState().setSelfPosition(fix({ position: { lat: 46, lon: -76 }, manual: true })));
    await act(async () => jest.advanceTimersByTime(30_000));
    await act(async () => usePresence.getState().setSelfHeading(200));
    expect(live.sent.map((m) => m.type)).toEqual(['position', 'stop']);
    await act(async () => usePresence.getState().setSelfPosition(fix({ position: { lat: 45.001, lon: -75 } })));
    expect(live.sent.map((m) => m.type)).toEqual(['position', 'stop', 'position']);
    expect(live.sent[2]).toMatchObject({ lat: 45.001, lon: -75 });
  });

  it('sends no stop for a manual position when nothing was shared', async () => {
    usePresence.setState({ selfPosition: fix({ manual: true }) });
    await render();
    const live = latest();
    await act(async () => live.receive({ type: 'snapshot', members: [] }));
    await act(async () => jest.advanceTimersByTime(5000));
    expect(live.sent).toEqual([]);
  });

  it('never sends a manual position', async () => {
    usePresence.setState({ selfPosition: fix({ manual: true }) });
    await render();
    const live = latest();
    await act(async () => live.receive({ type: 'snapshot', members: [] }));
    await act(async () => jest.advanceTimersByTime(30_000));
    expect(positionsSent(live)).toEqual([]);
  });

  it('sends nothing while Share my location is off, and the current fix at once when turned on', async () => {
    useSettings.setState({ shareLocation: false });
    usePresence.setState({ selfPosition: fix() });
    await render();
    const live = latest();
    await act(async () => live.receive({ type: 'snapshot', members: [] }));
    await act(async () => jest.advanceTimersByTime(30_000));
    expect(positionsSent(live)).toEqual([]);
    await act(async () => usePresence.getState().setSelfPosition(fix()));
    expect(positionsSent(live)).toEqual([]);
    await act(async () => setSharing(true));
    expect(positionsSent(live)).toHaveLength(1);
  });

  it('turning it off sends stop, then the DELETE, and clears the flag on 204', async () => {
    usePresence.setState({ selfPosition: fix() });
    const order: string[] = [];
    mockDelete.mockImplementation(async () => {
      order.push('DELETE');
      return response(204);
    });
    await render();
    const live = latest();
    await act(async () => live.receive({ type: 'snapshot', members: [] }));
    const originalPush = live.sent.push.bind(live.sent);
    live.sent.push = (...m: ClientMessage[]) => {
      m.forEach((x) => order.push(x.type));
      return originalPush(...m);
    };
    await act(async () => {
      setSharing(false);
      expect(useSettings.getState().liveDeletePending).toBe(true);
    });
    await flush();
    expect(order).toEqual(['stop', 'DELETE']);
    expect(mockDelete).toHaveBeenCalledWith('/api/v1/live/position/');
    expect(useSettings.getState().liveDeletePending).toBe(false);
    await act(async () => jest.advanceTimersByTime(30_000));
    expect(positionsSent(live)).toHaveLength(1);
  });

  it('off while offline, then on: the DELETE runs before the first position', async () => {
    usePresence.setState({ selfPosition: fix() });
    mockDelete.mockRejectedValue(new TypeError('Network request failed'));
    const hook = await render();
    await act(async () => latest().receive({ type: 'snapshot', members: [] }));
    await act(async () => setSharing(false));
    await flush();
    expect(useSettings.getState().liveDeletePending).toBe(true);
    // Offline: the socket drops away. Sharing goes back on before it's back.
    await act(async () => appStateCb?.('background'));
    await act(async () => setSharing(true));
    await flush();
    // Back online: the DELETE now works, but the reconnect and the DELETE race; nothing goes out until it answered.
    let answer: (v: unknown) => void = () => {};
    mockDelete.mockReset().mockImplementation(() => new Promise((resolve) => (answer = resolve)));
    await act(async () => appStateCb?.('active'));
    const live = latest();
    await act(async () => live.receive({ type: 'snapshot', members: [] }));
    await act(async () => jest.advanceTimersByTime(20_000));
    expect(positionsSent(live)).toEqual([]);
    expect(mockDelete).toHaveBeenCalledTimes(1);
    await act(async () => usePresence.getState().setSelfPosition(fix()));
    expect(positionsSent(live)).toEqual([]);
    await act(async () => answer(response(204)));
    expect(useSettings.getState().liveDeletePending).toBe(false);
    expect(positionsSent(live)).toHaveLength(1);
    await hook.unmount();
  });

  it('keeps the flag on offline and 5xx, and clears it on 503 live_unavailable and 401', async () => {
    await render();
    const offAgain = async (answer: () => Promise<unknown>) => {
      mockDelete.mockReset().mockImplementation(answer);
      await act(async () => setSharing(false));
      await flush();
      return useSettings.getState().liveDeletePending;
    };
    expect(await offAgain(() => Promise.reject(new TypeError('Network request failed')))).toBe(true);
    expect(await offAgain(async () => response(500, { code: 'server_error', detail: 'x' }))).toBe(true);
    expect(await offAgain(async () => response(503, { code: 'live_unavailable', detail: 'x' }))).toBe(false);
    expect(await offAgain(async () => response(401, { code: 'not_authenticated', detail: 'x' }))).toBe(false);
  });

  it('retries a pending DELETE when the app becomes active', async () => {
    useSettings.setState({ liveDeletePending: true, shareLocation: false });
    mockDelete.mockRejectedValue(new TypeError('Network request failed'));
    await render();
    await flush();
    expect(mockDelete).toHaveBeenCalledTimes(1);
    mockDelete.mockReset().mockResolvedValue(response(204));
    await act(async () => appStateCb?.('background'));
    await act(async () => appStateCb?.('active'));
    await flush();
    expect(mockDelete).toHaveBeenCalledTimes(1);
    expect(useSettings.getState().liveDeletePending).toBe(false);
  });

  it('does not try the DELETE signed out', async () => {
    useAccount.setState({ user: null });
    useSettings.setState({ liveDeletePending: true });
    await render();
    await flush();
    expect(mockDelete).not.toHaveBeenCalled();
  });
});
