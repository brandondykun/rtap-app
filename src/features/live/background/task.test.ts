import * as Location from 'expo-location';
import * as TaskManager from 'expo-task-manager';

import { api } from '@/lib/api/client';
import { DEFAULT_ACCOUNT, useAccount } from '@/stores/account';
import { useLocationSharing } from '@/stores/location-sharing';
import { useToast } from '@/stores/toast';

import { OWNER_STOP_NOTICE } from '../messages';
import { BACKGROUND_TASK, backgroundController, readBackgroundJob, stopBackgroundSharing } from './controller';
import type { BackgroundInputs } from './decide';
import './task';

jest.mock('@/lib/api/client', () => ({ ...jest.requireActual('@/lib/api/client'), api: { POST: jest.fn() } }));
const mockPost = api.POST as jest.Mock;

const runTask = (body: unknown) => (TaskManager as unknown as { __run: (name: string, body: unknown) => Promise<unknown> }).__run(BACKGROUND_TASK, body);

const T = 1_700_000_000_000;
const CREATED = 1_699_000_000_000;
const STOP = '2023-11-14T22:00:00.000Z';
const ACCOUNT = '6f1c1f9e-6b3c-4c8e-9f27-2d6f0c0a1b2c';
const RUN: BackgroundInputs = {
  signedIn: true,
  accountId: ACCOUNT,
  missionId: 'm-1',
  role: 'member',
  running: true,
  liveAvailable: true,
  sharingOn: true,
  permission: 'always',
  mapOpen: true,
  appState: 'background',
};

type Coords = { latitude: number; longitude: number; accuracy: number | null; heading: number | null; speed: number | null };
const loc = (over: Partial<Coords> = {}, timestamp = Date.now()) => ({
  timestamp,
  coords: { latitude: 45, longitude: -75, altitude: null, altitudeAccuracy: null, accuracy: 5, heading: 90, speed: 2, ...over },
});
const batch = (...locations: ReturnType<typeof loc>[]) => ({ data: { locations }, error: null, executionInfo: { eventId: '1', taskName: BACKGROUND_TASK, appState: 'background' } });
// About 1.1 m per 0.00001 degree of latitude.
const north = (m: number) => 45 + m / 111_132;

const response = (status: number, body?: object) =>
  body ? { error: body, response: new Response(JSON.stringify(body), { status }) } : { data: undefined, response: new Response(null, { status }) };

let running = false;
const start = Location.startLocationUpdatesAsync as jest.Mock;
const stop = Location.stopLocationUpdatesAsync as jest.Mock;
const hasStarted = Location.hasStartedLocationUpdatesAsync as jest.Mock;

beforeEach(async () => {
  jest.useFakeTimers({ now: T, doNotFake: ['nextTick', 'setImmediate', 'queueMicrotask'] });
  start.mockReset().mockImplementation(async () => void (running = true));
  stop.mockReset().mockImplementation(async () => void (running = false));
  hasStarted.mockReset().mockImplementation(async () => running);
  mockPost.mockReset().mockResolvedValue(response(204));
  useAccount.setState({ ...DEFAULT_ACCOUNT, user: { id: ACCOUNT } as never });
  useLocationSharing.setState({ byMission: {}, legacyOffBefore: null, liveClearPending: [] });
  useToast.setState({ toast: null });
  await stopBackgroundSharing();
  await backgroundController.sync(RUN, { name: 'Ridgeline', createdAtMs: CREATED });
  expect(running).toBe(true);
});
afterEach(() => {
  jest.useRealTimers();
});

const sentBodies = () => mockPost.mock.calls.map((call) => call[1].body);

describe('the background location task', () => {
  it('is defined when the module loads (a launch without the UI registers it)', () => {
    expect(TaskManager.isTaskDefined(BACKGROUND_TASK)).toBe(true);
  });

  it("posts the batch's newest fix as a background position, with the acknowledged stop", async () => {
    useLocationSharing.setState({ byMission: { 'm-1': { on: true, ackStop: STOP, lastStop: STOP } } });
    await runTask(batch(loc({ latitude: 44 }, T - 2000), loc({ heading: 180, speed: 3, accuracy: 7 }, T - 500.4), loc({ latitude: 43 }, T - 1000)));
    expect(mockPost).toHaveBeenCalledTimes(1);
    expect(mockPost.mock.calls[0][0]).toBe('/api/v1/missions/{mission_id}/position/');
    expect(mockPost.mock.calls[0][1].params).toEqual({ path: { mission_id: 'm-1' } });
    expect(sentBodies()[0]).toEqual({ lat: 45, lon: -75, heading: 180, accuracy: 7, at: T - 500, source: 'background', ack_stop: STOP });
  });

  it('sends no heading while still (0.5 m/s or less)', async () => {
    await runTask(batch(loc({ speed: 0.2 })));
    expect(sentBodies()[0]).toMatchObject({ heading: null, ack_stop: null });
  });

  it('sends again after moving 15 m, or after 45 s while still', async () => {
    await runTask(batch(loc()));
    jest.setSystemTime(T + 5000);
    await runTask(batch(loc({ latitude: north(10) })));
    expect(mockPost).toHaveBeenCalledTimes(1);
    await runTask(batch(loc({ latitude: north(16) })));
    expect(mockPost).toHaveBeenCalledTimes(2);
    jest.setSystemTime(T + 5000 + 44_000);
    await runTask(batch(loc({ latitude: north(16) })));
    expect(mockPost).toHaveBeenCalledTimes(2);
    jest.setSystemTime(T + 5000 + 45_000);
    await runTask(batch(loc({ latitude: north(16) })));
    expect(mockPost).toHaveBeenCalledTimes(3);
  });

  it('does not count a failed send: the next fix tries again', async () => {
    mockPost.mockResolvedValueOnce(response(503, { code: 'live_unavailable', detail: 'Off.' }));
    await runTask(batch(loc()));
    jest.setSystemTime(T + 3000);
    await runTask(batch(loc()));
    expect(mockPost).toHaveBeenCalledTimes(2);
    expect(running).toBe(true);
  });

  it('sends nothing while the app is in front (the live socket does)', async () => {
    await runTask({ ...batch(loc()), executionInfo: { eventId: '1', taskName: BACKGROUND_TASK, appState: 'active' } });
    expect(mockPost).not.toHaveBeenCalled();
  });

  it('ignores an error from the system and an empty batch', async () => {
    await runTask({ data: null, error: { code: 0, message: 'denied' }, executionInfo: { eventId: '1', taskName: BACKGROUND_TASK } });
    await runTask(batch());
    expect(mockPost).not.toHaveBeenCalled();
    expect(running).toBe(true);
  });

  describe('stops the updates', () => {
    const expectStopped = () => {
      expect(running).toBe(false);
      expect(readBackgroundJob()).toBeNull();
    };

    it("when the mission's switch is off by the time a fix arrives", async () => {
      useLocationSharing.setState({ byMission: { 'm-1': { on: false, ackStop: null, lastStop: null } } });
      await runTask(batch(loc()));
      expect(mockPost).not.toHaveBeenCalled();
      expectStopped();
    });

    it('when signed out or another account is in', async () => {
      useAccount.setState({ user: { id: 'someone-else' } as never });
      await runTask(batch(loc()));
      expect(mockPost).not.toHaveBeenCalled();
      expectStopped();
    });

    it('when there is no job (stopped meanwhile, or left over from before)', async () => {
      await stopBackgroundSharing();
      running = true;
      await runTask(batch(loc()));
      expect(mockPost).not.toHaveBeenCalled();
      expect(running).toBe(false);
    });

    it('on 404 (no longer a member)', async () => {
      mockPost.mockResolvedValueOnce(response(404, { code: 'not_found', detail: 'Not found.' }));
      await runTask(batch(loc()));
      expectStopped();
    });

    it('on 409 mission_not_running', async () => {
      mockPost.mockResolvedValueOnce(response(409, { code: 'mission_not_running', detail: 'The mission is not running.' }));
      await runTask(batch(loc()));
      expectStopped();
    });

    it("on 409 location_stopped, turning the mission's switch off with the member's notice", async () => {
      mockPost.mockResolvedValueOnce(response(409, { code: 'location_stopped', detail: 'Stopped.', data: { stopped_at: STOP } }));
      await runTask(batch(loc()));
      expectStopped();
      expect(useLocationSharing.getState().byMission['m-1']).toMatchObject({ on: false, lastStop: STOP });
      expect(useToast.getState().toast?.message).toBe(OWNER_STOP_NOTICE);
    });

    it('on a 401 the refresh could not fix (the session ended)', async () => {
      mockPost.mockResolvedValueOnce(response(401, { code: 'not_authenticated', detail: 'Signed out.' }));
      await runTask(batch(loc()));
      expectStopped();
    });
  });

  it.each<[string, () => unknown]>([
    ['429', () => response(429, { code: 'rate_limited', detail: 'Slow down.' })],
    ['500', () => response(500)],
    ['503 live_unavailable', () => response(503, { code: 'live_unavailable', detail: 'Off.' })],
    ['no connection', () => Promise.reject(new TypeError('Network request failed'))],
  ])('keeps running after %s, skipping that fix', async (_name, answer) => {
    mockPost.mockImplementationOnce(answer);
    await runTask(batch(loc()));
    expect(running).toBe(true);
    expect(readBackgroundJob()).not.toBeNull();
  });
});
