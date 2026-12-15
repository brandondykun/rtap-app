import { act, renderHook } from '@testing-library/react-native';
import { AppState, type AppStateStatus } from 'react-native';

import type { MissionRole } from '@/features/sharing/roles';
import * as Location from 'expo-location';

import { api } from '@/lib/api/client';
import { DEFAULT_ACCOUNT, useAccount } from '@/stores/account';
import { INITIAL_PRESENCE, usePresence, type SelfPosition } from '@/stores/presence';
import { useLocationSharing } from '@/stores/location-sharing';
import { INITIAL_TEAMMATES, useTeammates } from '@/stores/teammates';
import { useToast } from '@/stores/toast';

import { BACKGROUND_TASK, jobInThisProcess, readBackgroundJob, stopBackgroundSharing } from './background/controller';
import type { LiveSocketOptions } from './live-socket';
import { OWNER_STOP_DETAIL, OWNER_STOP_NOTICE } from './messages';
import type { ClientMessage, ServerMember, ServerMessage } from './protocol';
import { resetLiveClearBackoff, setSharing } from './sharing-switch';
import { useLiveLocations } from './use-live-locations';

const CREATED = 1_699_000_000_000;
const STOP = '2023-11-14T22:00:00.000Z';
const mockState = { role: 'member' as MissionRole, synced: true, running: true, locationStoppedAt: null as number | null, joinedAt: null as string | null };

jest.mock('@/features/sharing/use-mission-access', () => ({
  useMissionAccess: () => ({ role: mockState.role, viewOnly: false, canInvite: false, known: true, joinedAt: mockState.joinedAt }),
}));
jest.mock('@/features/sharing/mission-run', () => ({
  ...jest.requireActual('@/features/sharing/mission-run'),
  useMissionRun: () => ({
    run: { startedAt: 1, endedAt: null, runsUntil: null, locationStoppedAt: mockState.locationStoppedAt, createdAt: 1_699_000_000_000 },
    state: mockState.running ? 'running' : 'stopped',
    now: 0,
  }),
}));
jest.mock('@/lib/db/command-context-provider', () => ({ useCommandContext: () => ({ synced: mockState.synced }) }));
jest.mock('@/features/account/op-passes', () => ({
  observeMissionNames: (_db: unknown, ids: string[]) => jest.requireActual('rxjs').of(new Map(ids.map((id) => [id, `Mission ${id}`]))),
}));
/** The root stack the map screen sits in: route names bottom to top, and the screen's navigation events. */
type Route = { key: string; name: string };
const MAP_KEY = 'map-1';
const mockNav = {
  routes: [] as Route[],
  listeners: new Map<string, Set<() => void>>(),
  getState: () => ({ index: mockNav.routes.length - 1, routes: mockNav.routes }),
  addListener: (type: string, cb: () => void) => {
    const set = mockNav.listeners.get(type) ?? new Set();
    set.add(cb);
    mockNav.listeners.set(type, set);
    return () => set.delete(cb);
  },
  emit: (type: string) => mockNav.listeners.get(type)?.forEach((cb) => cb()),
};
const mockPush = jest.fn();
jest.mock('expo-router', () => ({ useNavigation: () => mockNav, useRoute: () => ({ key: MAP_KEY }), router: { push: (to: unknown) => mockPush(to) } }));
/** Opens a route over the stack's top, as the root stack would: the map blurs and the stack's state changes. */
const pushRoute = (name: string, key = `${name}-${mockNav.routes.length}`) =>
  act(async () => {
    const wasTop = mockNav.routes[mockNav.routes.length - 1]?.key === MAP_KEY;
    mockNav.routes = [...mockNav.routes, { key, name }];
    mockNav.emit('state');
    if (wasTop) mockNav.emit('blur');
  });
const popRoute = () =>
  act(async () => {
    mockNav.routes = mockNav.routes.slice(0, -1);
    mockNav.emit('state');
    if (mockNav.routes[mockNav.routes.length - 1]?.key === MAP_KEY) mockNav.emit('focus');
  });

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
const user = (over: { public_id?: string; live_locations?: boolean; needs_terms?: boolean } = {}) => ({
  id: '6f1c1f9e-6b3c-4c8e-9f27-2d6f0c0a1b2c',
  email: 'viper1@ridgeline.team',
  email_confirmed: true,
  needs_terms: false,
  public_id: 'VPR123',
  date_joined: '2026-11-19T00:00:00Z',
  subscription: null,
  subscription_ended_at: null, op_passes: [],
  live_locations: true, max_hosted_missions: 100,
  ...over,
});

const mate = (publicId: string): ServerMember => ({ publicId, lat: 45.1, lon: -75.1, heading: 10, accuracy: 4, ageMs: 1000, source: 'live' });
const fix = (over: Partial<SelfPosition> = {}): SelfPosition => ({ position: { lat: 45, lon: -75 }, accuracyM: 5, timestamp: Date.now(), ...over });

let appStateCb: ((s: AppStateStatus) => void) | null = null;
const latest = () => mockSockets[mockSockets.length - 1];
const positionsSent = (live: FakeLive) => live.sent.filter((m) => m.type === 'position');
const flush = () => act(async () => {});

const response = (status: number, body?: object) =>
  body ? { error: body, response: new Response(JSON.stringify(body), { status }) } : { data: undefined, response: new Response(null, { status }) };

beforeEach(() => {
  jest.useFakeTimers({ now: 1_700_000_000_000 });
  resetLiveClearBackoff();
  mockSockets.length = 0;
  Object.assign(mockState, { role: 'member', synced: true, running: true, locationStoppedAt: null, joinedAt: null });
  mockNav.routes = [
    { key: 'index-0', name: 'index' },
    { key: MAP_KEY, name: 'missions/[missionId]' },
  ];
  mockNav.listeners.clear();
  mockDelete.mockReset().mockResolvedValue(response(204));
  appStateCb = null;
  Object.defineProperty(AppState, 'currentState', { value: 'active', configurable: true, writable: true });
  jest.spyOn(AppState, 'addEventListener').mockImplementation((_t, cb) => {
    appStateCb = cb as (s: AppStateStatus) => void;
    return { remove: () => (appStateCb = null) } as never;
  });
  useLocationSharing.setState({ byMission: {}, legacyOffBefore: null, liveClearPending: [], askedForAlways: false });
  mockPush.mockReset();
  useToast.setState({ toast: null });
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
    ['a mission that is not running', () => (mockState.running = false)],
    ['a file that does not sync', () => (mockState.synced = false)],
    ['signed out', () => useAccount.setState({ user: null })],
    ['live locations off on the server', () => useAccount.setState({ user: user({ live_locations: false }) })],
    ['an account behind on the Terms', () => useAccount.setState({ user: user({ needs_terms: true }) })],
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

  it.each(['menu', 'settings', 'team/[missionId]', 'team/identity/[missionId]', 'about'])(
    'keeps the socket open and teammates shown under %s over the map',
    async (name) => {
      await render();
      const live = latest();
      await act(async () => live.receive({ type: 'snapshot', members: [mate('AAA111')] }));
      await pushRoute(name);
      await act(async () => jest.advanceTimersByTime(5000));
      expect(live.closed).toBe(false);
      expect(mockSockets).toHaveLength(1);
      expect(Object.keys(useTeammates.getState().byPublicId)).toEqual(['AAA111']);
      await popRoute();
      expect(live.closed).toBe(false);
      expect(mockSockets).toHaveLength(1);
    },
  );

  it("closes when another mission's map opens over it, and reopens when that map closes", async () => {
    await render();
    const live = latest();
    await act(async () => live.receive({ type: 'snapshot', members: [mate('AAA111')] }));
    await pushRoute('missions/[missionId]', 'map-2');
    expect(live.closed).toBe(true);
    expect(useTeammates.getState().byPublicId).toEqual({});
    expect(mockSockets).toHaveLength(1);
    await popRoute();
    expect(mockSockets).toHaveLength(2);
    expect(latest().closed).toBe(false);
  });

  it("closes when a sheet over the map opens another mission's map (Team's copy)", async () => {
    await render();
    const live = latest();
    await pushRoute('team/[missionId]');
    expect(live.closed).toBe(false);
    await pushRoute('missions/[missionId]', 'map-2');
    expect(live.closed).toBe(true);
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

  it('on a final close (mission_not_running) stays closed, and connects again once sync says it runs', async () => {
    const hook = await render();
    await act(async () => latest().options.onFinalClose('mission_not_running'));
    mockState.running = false;
    await hook.rerender({ missionId: MISSION });
    expect(mockSockets).toHaveLength(1);
    mockState.running = true;
    await hook.rerender({ missionId: MISSION });
    expect(mockSockets).toHaveLength(2);
  });

  it('closed for terms_needed (4009), connects again once the account has agreed', async () => {
    await render();
    await act(async () => {
      // What the socket does on a 4009: the account is marked behind, then the close is final.
      useAccount.getState().markNeedsTerms();
      latest().options.onFinalClose('terms_needed');
    });
    expect(mockSockets).toHaveLength(1);
    await act(async () => useAccount.getState().setUser(user({ needs_terms: false })));
    expect(mockSockets).toHaveLength(2);
    expect(latest().closed).toBe(false);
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
    expect(positionsSent(latest())).toEqual([{ type: 'position', lat: 45, lon: -75, heading: 123, accuracy: 5, at: 1_700_000_000_000, source: 'live', ackStop: null }]);
  });

  it('follows the send policy for new fixes, and keeps a still device fresh every 15 s', async () => {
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

  it('keeps a still device fresh every 15 s while the map is open, even with no new GPS fix', async () => {
    // A still phone's GPS reports nothing new (it only reports after a metre's move), and one indoors may lose GPS:
    // either way the map is open, so teammates must never see it dim. The last fix goes out again as it was.
    usePresence.setState({ selfPosition: fix(), selfHeading: null });
    await render();
    const live = latest();
    await act(async () => live.receive({ type: 'snapshot', members: [] }));
    expect(positionsSent(live)).toHaveLength(1);
    await act(async () => jest.advanceTimersByTime(14_000));
    expect(positionsSent(live)).toHaveLength(1);
    await act(async () => jest.advanceTimersByTime(1000));
    expect(positionsSent(live)).toHaveLength(2);
    // An hour still: one every 15 s, each the same fix.
    await act(async () => jest.advanceTimersByTime(60 * 60_000));
    const sent = positionsSent(live);
    expect(sent).toHaveLength(2 + 240);
    expect(new Set(sent.map((m) => JSON.stringify(m))).size).toBe(1);
    // A new fix after moving goes out at once (2 s after the last keepalive).
    await act(async () => jest.advanceTimersByTime(2000));
    await act(async () => usePresence.getState().setSelfPosition(fix({ position: { lat: 45.001, lon: -75 } })));
    expect(positionsSent(live).at(-1)).toMatchObject({ lat: 45.001, at: Date.now() });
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

  it('sends the ackStop this device holds for the mission', async () => {
    useLocationSharing.setState({ byMission: { [MISSION]: { on: true, ackStop: STOP, lastStop: STOP } } });
    usePresence.setState({ selfPosition: fix() });
    await render();
    await act(async () => latest().receive({ type: 'snapshot', members: [] }));
    expect(positionsSent(latest())).toEqual([expect.objectContaining({ source: 'live', ackStop: STOP })]);
  });
});

describe('useLiveLocations: the mission switch', () => {
  const clearPath = '/api/v1/missions/{mission_id}/position/';
  const clearOf = (missionId: string) => [clearPath, { params: { path: { mission_id: missionId } } }];

  it('sends nothing while sharing is off for this mission, and the current fix at once when turned on', async () => {
    useLocationSharing.setState({ byMission: { [MISSION]: { on: false, ackStop: null, lastStop: null } } });
    usePresence.setState({ selfPosition: fix() });
    await render();
    const live = latest();
    await act(async () => live.receive({ type: 'snapshot', members: [] }));
    await act(async () => jest.advanceTimersByTime(30_000));
    expect(positionsSent(live)).toEqual([]);
    await act(async () => usePresence.getState().setSelfPosition(fix()));
    expect(positionsSent(live)).toEqual([]);
    await act(async () => setSharing(MISSION, true));
    expect(positionsSent(live)).toHaveLength(1);
  });

  it('a mission created before the old all-missions setting was turned off starts off', async () => {
    useLocationSharing.setState({ legacyOffBefore: CREATED + 1 });
    usePresence.setState({ selfPosition: fix() });
    await render();
    await act(async () => latest().receive({ type: 'snapshot', members: [] }));
    await act(async () => jest.advanceTimersByTime(30_000));
    expect(positionsSent(latest())).toEqual([]);
  });

  it('turning it off in mission A stops A at once and keeps sharing in B (Review Focus 3)', async () => {
    usePresence.setState({ selfPosition: fix() });
    await render();
    const a = latest();
    await renderHook(() => useLiveLocations('m-2'));
    const b = latest();
    await act(async () => a.receive({ type: 'snapshot', members: [] }));
    await act(async () => b.receive({ type: 'snapshot', members: [] }));
    await act(async () => setSharing(MISSION, false));
    await flush();
    expect(a.sent.map((m) => m.type)).toEqual(['position', 'stop']);
    expect(mockDelete).toHaveBeenCalledTimes(1);
    expect(mockDelete).toHaveBeenCalledWith(...clearOf(MISSION));
    expect(useLocationSharing.getState().sharingOn('m-2', CREATED)).toBe(true);
    await act(async () => jest.advanceTimersByTime(15_000));
    expect(positionsSent(a)).toHaveLength(1);
    expect(positionsSent(b)).toHaveLength(2);
    expect(b.sent.some((m) => m.type === 'stop')).toBe(false);
  });

  it('turning it off sends stop, then the mission DELETE, and clears the pending entry on 204', async () => {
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
      setSharing(MISSION, false);
      expect(useLocationSharing.getState().liveClearPending).toEqual([MISSION]);
    });
    await flush();
    expect(order).toEqual(['stop', 'DELETE']);
    expect(mockDelete).toHaveBeenCalledWith(...clearOf(MISSION));
    expect(useLocationSharing.getState().liveClearPending).toEqual([]);
    await act(async () => jest.advanceTimersByTime(30_000));
    expect(positionsSent(live)).toHaveLength(1);
  });

  it('off while offline, then on: the DELETE runs before the first position', async () => {
    usePresence.setState({ selfPosition: fix() });
    mockDelete.mockRejectedValue(new TypeError('Network request failed'));
    const hook = await render();
    await act(async () => latest().receive({ type: 'snapshot', members: [] }));
    await act(async () => setSharing(MISSION, false));
    await flush();
    expect(useLocationSharing.getState().liveClearPending).toEqual([MISSION]);
    // Offline: the socket drops away. Sharing goes back on before it's back.
    await act(async () => appStateCb?.('background'));
    await act(async () => setSharing(MISSION, true));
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
    expect(useLocationSharing.getState().liveClearPending).toEqual([]);
    expect(positionsSent(live)).toHaveLength(1);
    await hook.unmount();
  });

  it('keeps it pending offline and on 5xx; settles on 204, 404, 503 live_unavailable and 401', async () => {
    await render();
    const offAgain = async (answer: () => Promise<unknown>) => {
      mockDelete.mockReset().mockImplementation(answer);
      await act(async () => setSharing(MISSION, false));
      await flush();
      return useLocationSharing.getState().liveClearPending.includes(MISSION);
    };
    expect(await offAgain(() => Promise.reject(new TypeError('Network request failed')))).toBe(true);
    expect(await offAgain(async () => response(500, { code: 'server_error', detail: 'x' }))).toBe(true);
    expect(await offAgain(async () => response(404, { code: 'not_found', detail: 'x' }))).toBe(false);
    expect(await offAgain(async () => response(503, { code: 'live_unavailable', detail: 'x' }))).toBe(false);
    expect(await offAgain(async () => response(401, { code: 'not_authenticated', detail: 'x' }))).toBe(false);
  });

  it('keeps it pending on a 403 terms_needed (the account agrees, then it goes)', async () => {
    await render();
    mockDelete.mockReset().mockResolvedValue(response(403, { code: 'terms_needed', detail: 'x' }));
    await act(async () => setSharing(MISSION, false));
    await flush();
    expect(useLocationSharing.getState().liveClearPending).toEqual([MISSION]);
  });

  it('clears every pending mission, one DELETE each', async () => {
    useLocationSharing.setState({ liveClearPending: ['m-a', 'm-b'] });
    await render();
    await flush();
    expect(mockDelete.mock.calls).toEqual([clearOf('m-a'), clearOf('m-b')]);
    expect(useLocationSharing.getState().liveClearPending).toEqual([]);
  });

  it('retries a pending DELETE when the app becomes active', async () => {
    useLocationSharing.setState({ liveClearPending: [MISSION], byMission: { [MISSION]: { on: false, ackStop: null, lastStop: null } } });
    mockDelete.mockRejectedValue(new TypeError('Network request failed'));
    await render();
    await flush();
    expect(mockDelete).toHaveBeenCalledTimes(1);
    mockDelete.mockReset().mockResolvedValue(response(204));
    await act(async () => appStateCb?.('background'));
    await act(async () => appStateCb?.('active'));
    await flush();
    expect(mockDelete).toHaveBeenCalledTimes(1);
    expect(useLocationSharing.getState().liveClearPending).toEqual([]);
  });

  it.each<[string, () => Promise<unknown>]>([
    ['a server error', async () => response(500, { code: 'server_error', detail: 'x' })],
    ['a rate limit', async () => response(429, { code: 'rate_limited', detail: 'x' })],
    ['no connection', () => Promise.reject(new TypeError('Network request failed'))],
  ])('while the map is open, retries an owed DELETE after %s, backing off 2, 5, 10, then every 30 s', async (_name, fail) => {
    mockDelete.mockImplementation(fail);
    await render();
    await act(async () => setSharing(MISSION, false));
    await flush();
    expect(mockDelete).toHaveBeenCalledTimes(1);
    const callsAfter = async (ms: number) => {
      await act(async () => jest.advanceTimersByTime(ms));
      await flush();
      return mockDelete.mock.calls.length;
    };
    expect(await callsAfter(1000)).toBe(1);
    expect(await callsAfter(1000)).toBe(2); // 2 s
    expect(await callsAfter(4000)).toBe(2);
    expect(await callsAfter(1000)).toBe(3); // 5 s
    expect(await callsAfter(9000)).toBe(3);
    expect(await callsAfter(1000)).toBe(4); // 10 s
    expect(await callsAfter(29_000)).toBe(4);
    expect(await callsAfter(1000)).toBe(5); // 30 s
    expect(await callsAfter(30_000)).toBe(6); // and 30 s from then on
    mockDelete.mockReset().mockResolvedValue(response(204));
    expect(await callsAfter(30_000)).toBe(1);
    expect(useLocationSharing.getState().liveClearPending).toEqual([]);
    expect(await callsAfter(120_000)).toBe(1);
  });

  it('does not retry on the tick with the app in the background', async () => {
    mockDelete.mockRejectedValue(new TypeError('Network request failed'));
    await render();
    await act(async () => setSharing(MISSION, false));
    await flush();
    await act(async () => appStateCb?.('background'));
    await act(async () => jest.advanceTimersByTime(60_000));
    await flush();
    expect(mockDelete).toHaveBeenCalledTimes(1);
  });

  it('does not try the DELETE signed out', async () => {
    useAccount.setState({ user: null });
    useLocationSharing.setState({ liveClearPending: [MISSION] });
    await render();
    await flush();
    expect(mockDelete).not.toHaveBeenCalled();
  });
});

describe("useLiveLocations: the owner's stop", () => {
  it('a location_stopped message turns the switch off, shows the notice, and nothing more is sent', async () => {
    usePresence.setState({ selfPosition: fix() });
    await render();
    const live = latest();
    await act(async () => live.receive({ type: 'snapshot', members: [] }));
    expect(positionsSent(live)).toHaveLength(1);
    await act(async () => live.receive({ type: 'location_stopped', at: STOP }));
    expect(useLocationSharing.getState().sharingOn(MISSION, CREATED)).toBe(false);
    expect(useLocationSharing.getState().byMission[MISSION].lastStop).toBe(STOP);
    expect(useToast.getState().toast).toMatchObject({ kind: 'info', message: OWNER_STOP_NOTICE, detail: OWNER_STOP_DETAIL });
    expect(live.closed).toBe(false);
    await act(async () => jest.advanceTimersByTime(30_000));
    expect(positionsSent(live)).toHaveLength(1);
    // The server already took the position down: no DELETE is owed.
    expect(mockDelete).not.toHaveBeenCalled();
    // Turned back on: positions acknowledge the stop.
    await act(async () => setSharing(MISSION, true));
    expect(positionsSent(live).at(-1)).toMatchObject({ ackStop: STOP });
  });

  it('a member who joined after the stop: a location_stopped keeps sharing on, with no notice, and the next position acknowledges it', async () => {
    mockState.joinedAt = '2023-11-14T23:00:00Z';
    usePresence.setState({ selfPosition: fix() });
    await render();
    const live = latest();
    await act(async () => live.receive({ type: 'snapshot', members: [] }));
    await act(async () => live.receive({ type: 'location_stopped', at: STOP }));
    expect(useLocationSharing.getState().sharingOn(MISSION, CREATED)).toBe(true);
    expect(useToast.getState().toast).toBeNull();
    expect(live.sent.filter((m) => m.type === 'stop')).toHaveLength(0);
    usePresence.setState({ selfPosition: fix({ position: { lat: 45.001, lon: -75 } }) });
    await act(async () => jest.advanceTimersByTime(30_000));
    expect(positionsSent(live).at(-1)).toMatchObject({ ackStop: STOP });
  });

  it("on the owner's own device: off, with no member notice", async () => {
    mockState.role = 'owner';
    await render();
    await act(async () => latest().receive({ type: 'snapshot', members: [] }));
    await act(async () => latest().receive({ type: 'location_stopped', at: STOP }));
    expect(useLocationSharing.getState().sharingOn(MISSION, CREATED)).toBe(false);
    expect(useToast.getState().toast).toBeNull();
  });

  it('a stop synced while the app was closed: off and the notice when the map opens, once (Review Focus 2)', async () => {
    mockState.locationStoppedAt = Date.parse(STOP);
    const first = await render();
    expect(useLocationSharing.getState().sharingOn(MISSION, CREATED)).toBe(false);
    expect(useToast.getState().toast?.message).toBe(OWNER_STOP_NOTICE);
    await first.unmount();
    useToast.setState({ toast: null });
    await render();
    expect(useToast.getState().toast).toBeNull();
  });
});

describe('useLiveLocations: background sharing', () => {
  const start = Location.startLocationUpdatesAsync as jest.Mock;
  const stop = Location.stopLocationUpdatesAsync as jest.Mock;
  const hasStarted = Location.hasStartedLocationUpdatesAsync as jest.Mock;
  const backgroundPermission = Location.getBackgroundPermissionsAsync as jest.Mock;
  let updating = false;

  beforeEach(async () => {
    start.mockReset().mockImplementation(async () => void (updating = true));
    stop.mockReset().mockImplementation(async () => void (updating = false));
    hasStarted.mockReset().mockImplementation(async () => updating);
    backgroundPermission.mockReset().mockResolvedValue({ status: 'granted', granted: true });
    await stopBackgroundSharing();
    updating = false;
    start.mockClear();
  });
  afterEach(() => backgroundPermission.mockReset().mockResolvedValue({ status: 'denied', granted: false }));

  const toBackground = () => act(async () => appStateCb?.('background'));

  it('starts the updates while the map is open in front (Android starts its service only then), and keeps them through the background and back', async () => {
    await render();
    await flush();
    expect(start).toHaveBeenCalledWith(BACKGROUND_TASK, expect.objectContaining({ foregroundService: expect.objectContaining({ notificationBody: `With Mission ${MISSION}. Turn it off on the mission's Team screen.` }) }));
    expect(readBackgroundJob()).toEqual({ missionId: MISSION, missionName: `Mission ${MISSION}`, missionCreatedAtMs: CREATED, accountId: user().id, role: 'member' });
    await toBackground();
    await act(async () => appStateCb?.('active'));
    expect(start).toHaveBeenCalledTimes(1);
    expect(stop).not.toHaveBeenCalled();
    expect(updating).toBe(true);
  });

  it.each<[string, () => void]>([
    ['only While Using permission', () => backgroundPermission.mockResolvedValue({ status: 'denied', granted: false })],
    ['a local mission', () => (mockState.role = 'local')],
    ['a mission that is not running', () => (mockState.running = false)],
    ['a file that does not sync', () => (mockState.synced = false)],
    ['signed out', () => useAccount.setState({ user: null })],
    ['live locations off on the server', () => useAccount.setState({ user: user({ live_locations: false }) })],
    ["the mission's switch off", () => useLocationSharing.setState({ byMission: { [MISSION]: { on: false, ackStop: null, lastStop: null } } })],
  ])('starts nothing with %s', async (_name, arrange) => {
    arrange();
    await render();
    await toBackground();
    expect(start).not.toHaveBeenCalled();
  });

  it.each<[string, () => Promise<void> | void]>([
    ['the mission stops running', () => (mockState.running = false)],
    ["the mission's switch turns off", () => setSharing(MISSION, false)],
    ['sign-out', () => useAccount.setState({ user: null })],
  ])('stops the updates when %s, in the background too', async (_name, change) => {
    const hook = await render();
    await toBackground();
    expect(updating).toBe(true);
    await act(async () => {
      await change();
      hook.rerender({ missionId: MISSION });
    });
    expect(updating).toBe(false);
  });

  it('keeps sharing when the role changes in the background (no refused restart), and refreshes the notification back in front', async () => {
    const setCurrent = (state: AppStateStatus) => Object.defineProperty(AppState, 'currentState', { value: state, configurable: true, writable: true });
    const hook = await render();
    await flush();
    expect(start).toHaveBeenCalledTimes(1);
    setCurrent('background');
    await toBackground();
    mockState.role = 'owner';
    await act(async () => hook.rerender({ missionId: MISSION }));
    await flush();
    expect(start).toHaveBeenCalledTimes(1);
    expect(updating).toBe(true);
    expect(jobInThisProcess()?.role).toBe('owner');
    setCurrent('active');
    await act(async () => appStateCb?.('active'));
    await flush();
    expect(start).toHaveBeenCalledTimes(2);
    expect(updating).toBe(true);
  });

  it('stops when the map closes, and when another mission opens over it', async () => {
    const hook = await render();
    await flush();
    expect(updating).toBe(true);
    await act(async () => hook.unmount());
    expect(updating).toBe(false);

    await render();
    await flush();
    expect(updating).toBe(true);
    await pushRoute('missions/[missionId]');
    expect(updating).toBe(false);
  });
});

describe('useLiveLocations: asking for Always', () => {
  const backgroundPermission = Location.getBackgroundPermissionsAsync as jest.Mock;
  const foregroundPermission = Location.getForegroundPermissionsAsync as jest.Mock;
  const GRANTED = { status: 'granted', granted: true };
  const DENIED = { status: 'denied', granted: false };
  const EXPLAIN = { pathname: '/team/background/[missionId]', params: { missionId: MISSION } };

  beforeEach(() => {
    backgroundPermission.mockReset().mockResolvedValue(DENIED);
    foregroundPermission.mockReset().mockResolvedValue(GRANTED);
  });
  afterEach(() => {
    backgroundPermission.mockReset().mockResolvedValue(DENIED);
    foregroundPermission.mockReset().mockResolvedValue(DENIED);
  });

  it('with only While Using, opens the explanation over the running shared mission, once on this device', async () => {
    const first = await render();
    await flush();
    expect(mockPush).toHaveBeenCalledTimes(1);
    expect(mockPush).toHaveBeenCalledWith(EXPLAIN);
    expect(useLocationSharing.getState().askedForAlways).toBe(true);
    await act(async () => appStateCb?.('background'));
    await act(async () => appStateCb?.('active'));
    await act(async () => first.unmount());
    await render();
    await flush();
    expect(mockPush).toHaveBeenCalledTimes(1);
  });

  it.each<[string, () => Promise<void> | void]>([
    ['Always already allowed', () => void backgroundPermission.mockResolvedValue(GRANTED)],
    ['no location permission', () => void foregroundPermission.mockResolvedValue(DENIED)],
    ['asked before', () => useLocationSharing.getState().noteAskedForAlways()],
    ["the mission's switch off", () => useLocationSharing.setState({ byMission: { [MISSION]: { on: false, ackStop: null, lastStop: null } } })],
    ['a mission that is not running', () => (mockState.running = false)],
    ['a local mission', () => (mockState.role = 'local')],
    ['a file that does not sync', () => (mockState.synced = false)],
    ['live locations off on the server', () => useAccount.setState({ user: user({ live_locations: false }) })],
    ['Team open over the map', () => void (mockNav.routes = [...mockNav.routes, { key: 'team-2', name: 'team/[missionId]' }])],
  ])('asks nothing with %s', async (_name, arrange) => {
    await arrange();
    await render();
    await flush();
    expect(mockPush).not.toHaveBeenCalled();
    expect(useLocationSharing.getState().askedForAlways).toBe(_name === 'asked before');
  });

  it('asks once the map is back on top', async () => {
    mockNav.routes = [...mockNav.routes, { key: 'team-2', name: 'team/[missionId]' }];
    await render();
    await flush();
    expect(mockPush).not.toHaveBeenCalled();
    await popRoute();
    await flush();
    expect(mockPush).toHaveBeenCalledWith(EXPLAIN);
  });
});
