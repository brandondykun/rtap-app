import * as Location from 'expo-location';
import { AppState } from 'react-native';

import * as sentry from '@/lib/monitoring/sentry';
import { DEFAULT_ACCOUNT, useAccount } from '@/stores/account';

import {
  BACKGROUND_TASK,
  backgroundController,
  backgroundUpdateOptions,
  jobInThisProcess,
  readBackgroundFailed,
  readBackgroundJob,
  readBackgroundSent,
  startBackgroundSharingFollowsApp,
  stopBackgroundSharing,
  writeBackgroundFailed,
  writeBackgroundSent,
  type BackgroundJob,
} from './controller';
import type { BackgroundInputs } from './decide';

const start = Location.startLocationUpdatesAsync as jest.Mock;
const stop = Location.stopLocationUpdatesAsync as jest.Mock;
const hasStarted = Location.hasStartedLocationUpdatesAsync as jest.Mock;

const RUN: BackgroundInputs = {
  signedIn: true,
  accountId: 'acct-1',
  missionId: 'm-1',
  role: 'member',
  running: true,
  liveAvailable: true,
  sharingOn: true,
  permission: 'always',
  mapOpen: true,
};
const MISSION = { name: 'Ridgeline', createdAtMs: 1_699_000_000_000 };
const JOB: BackgroundJob = { missionId: 'm-1', missionName: 'Ridgeline', missionCreatedAtMs: 1_699_000_000_000, accountId: 'acct-1', role: 'member' };

/** Native updates as the mocks see them: started by `start`, ended by `stop`. */
let running = false;

const setAppState = (state: string) => Object.defineProperty(AppState, 'currentState', { value: state, configurable: true, writable: true });

beforeEach(async () => {
  setAppState('active');
  start.mockReset().mockImplementation(async () => void (running = true));
  stop.mockReset().mockImplementation(async () => void (running = false));
  hasStarted.mockReset().mockImplementation(async () => running);
  await stopBackgroundSharing();
  running = false;
  start.mockClear();
  stop.mockClear();
});

describe('backgroundUpdateOptions', () => {
  it('asks for every high-accuracy fix (no distance filter: a still device still wakes), batched every 3 s, unpaused, with the iOS indicator and the Android notification', () => {
    expect(backgroundUpdateOptions(JOB, 'ios')).toEqual({
      accuracy: Location.Accuracy.High,
      distanceInterval: 0,
      deferredUpdatesInterval: 3000,
      pausesUpdatesAutomatically: false,
      showsBackgroundLocationIndicator: true,
      foregroundService: {
        notificationTitle: 'Sharing your location',
        notificationBody: "With Ridgeline. Turn it off on the mission's Team screen.",
        killServiceOnDestroy: true,
      },
    });
  });

  it('asks Android for a fix every 3 s', () => {
    expect(backgroundUpdateOptions(JOB, 'android')).toEqual({ ...backgroundUpdateOptions(JOB, 'ios'), timeInterval: 3000 });
  });
});

describe('backgroundController.sync', () => {
  it('starts the updates and keeps the job for the task, in this process, once the decision holds', async () => {
    await backgroundController.sync(RUN, MISSION);
    expect(start).toHaveBeenCalledTimes(1);
    expect(start).toHaveBeenCalledWith(BACKGROUND_TASK, backgroundUpdateOptions(JOB, 'ios'));
    expect(readBackgroundJob()).toEqual(JOB);
    expect(jobInThisProcess()).toEqual(JOB);
  });

  it('starts once for the same inputs, and again with a new mission name (the notification)', async () => {
    await backgroundController.sync(RUN, MISSION);
    await backgroundController.sync({ ...RUN }, { ...MISSION });
    expect(start).toHaveBeenCalledTimes(1);
    await backgroundController.sync(RUN, { ...MISSION, name: 'Ridgeline 2' });
    expect(start).toHaveBeenCalledTimes(2);
    expect(readBackgroundJob()?.missionName).toBe('Ridgeline 2');
  });

  it('starts the cadence over: the first background fix goes out at once', async () => {
    writeBackgroundSent({ lat: 45, lon: -75, sentAtMs: 1 });
    await backgroundController.sync(RUN, MISSION);
    expect(readBackgroundSent()).toBeNull();
  });

  it.each<[string, Partial<BackgroundInputs>, { name?: string }]>([
    ['the owner renames the mission', {}, { name: 'Ridgeline 2' }],
    ['the role changes', { role: 'owner' }, {}],
  ])('in the background, keeps the running job when %s (Android refuses a start there), and refreshes it back in front', async (_name, change, mission) => {
    await backgroundController.sync(RUN, MISSION);
    setAppState('background');
    const changed = { ...JOB, ...(change.role ? { role: change.role as BackgroundJob['role'] } : {}), ...(mission.name ? { missionName: mission.name } : {}) };
    await backgroundController.sync({ ...RUN, ...change }, { ...MISSION, ...mission });
    expect(start).toHaveBeenCalledTimes(1);
    expect(stop).not.toHaveBeenCalled();
    expect(running).toBe(true);
    // The task reads the new fields at once (the role decides the member's notice).
    expect(jobInThisProcess()).toEqual(changed);
    expect(readBackgroundJob()).toEqual(changed);
    // A refused start would have stopped sharing; nothing was attempted, so a sync in the background keeps it.
    await backgroundController.sync({ ...RUN, ...change }, { ...MISSION, ...mission });
    expect(start).toHaveBeenCalledTimes(1);
    // Back in front: started again with the new notification text, once.
    setAppState('active');
    await backgroundController.sync({ ...RUN, ...change }, { ...MISSION, ...mission });
    expect(start).toHaveBeenCalledTimes(2);
    expect(start).toHaveBeenLastCalledWith(BACKGROUND_TASK, backgroundUpdateOptions(changed, 'ios'));
    await backgroundController.sync({ ...RUN, ...change }, { ...MISSION, ...mission });
    expect(start).toHaveBeenCalledTimes(2);
    expect(running).toBe(true);
  });

  it('in the background, still stops when the mission stops or the switch turns off', async () => {
    await backgroundController.sync(RUN, MISSION);
    setAppState('background');
    await backgroundController.sync({ ...RUN, sharingOn: false }, { ...MISSION, name: 'Renamed' });
    expect(running).toBe(false);
    expect(jobInThisProcess()).toBeNull();
  });

  it('does not start before the mission name and creation time are read', async () => {
    await backgroundController.sync(RUN, null);
    expect(start).not.toHaveBeenCalled();
  });

  it.each<[string, Partial<BackgroundInputs>]>([
    ['the mission stops running', { running: false }],
    ['the switch turns off', { sharingOn: false }],
    ['the map closes', { mapOpen: false }],
    ['permission drops to while in use', { permission: 'whenInUse' }],
    ['sign-out', { signedIn: false, accountId: null }],
  ])('stops the updates and forgets the job when %s', async (_name, change) => {
    await backgroundController.sync(RUN, MISSION);
    await backgroundController.sync({ ...RUN, ...change }, MISSION);
    expect(stop).toHaveBeenCalledWith(BACKGROUND_TASK);
    expect(running).toBe(false);
    expect(readBackgroundJob()).toBeNull();
    expect(jobInThisProcess()).toBeNull();
  });

  it('stops on an account switch, whichever mission reports it', async () => {
    await backgroundController.sync(RUN, MISSION);
    await backgroundController.sync({ ...RUN, accountId: 'acct-2', missionId: 'm-9', mapOpen: false }, null);
    expect(running).toBe(false);
  });

  it("leaves another mission's job alone: a map covered by the running one reports its own mission closed", async () => {
    await backgroundController.sync(RUN, MISSION);
    await backgroundController.sync({ ...RUN, missionId: 'm-0', mapOpen: false }, { name: 'Below', createdAtMs: 1 });
    expect(stop).not.toHaveBeenCalled();
    expect(running).toBe(true);
    expect(readBackgroundJob()).toEqual(JOB);
  });

  it('moves to another mission when that one is the open map', async () => {
    await backgroundController.sync(RUN, MISSION);
    await backgroundController.sync({ ...RUN, missionId: 'm-2' }, { name: 'Other', createdAtMs: 5 });
    expect(start).toHaveBeenCalledTimes(2);
    expect(readBackgroundJob()?.missionId).toBe('m-2');
  });

  it('runs the start and stop in order: a quick on-off leaves the updates off', async () => {
    const first = backgroundController.sync(RUN, MISSION);
    const second = backgroundController.sync({ ...RUN, sharingOn: false }, MISSION);
    await Promise.all([first, second]);
    expect(running).toBe(false);
    expect(readBackgroundJob()).toBeNull();
  });

  it('reports a start the system refuses, forgets the job and tries again on the next sync', async () => {
    const report = jest.spyOn(sentry, 'reportSuspect').mockImplementation(() => {});
    start.mockRejectedValueOnce(new Error('Foreground service cannot be started when the application is in the background'));
    await backgroundController.sync(RUN, MISSION);
    expect(report).toHaveBeenCalledWith('[live] background updates did not start', expect.objectContaining({ error: expect.any(String) }));
    expect(readBackgroundJob()).toBeNull();
    await backgroundController.sync({ ...RUN }, MISSION);
    expect(running).toBe(true);
    report.mockRestore();
  });

  it('does nothing when told to stop with nothing started', async () => {
    await backgroundController.sync({ ...RUN, sharingOn: false }, MISSION);
    expect(stop).not.toHaveBeenCalled();
  });
});

describe('stopBackgroundSharing', () => {
  it('stops the updates and forgets the job; the same inputs start them again', async () => {
    await backgroundController.sync(RUN, MISSION);
    await stopBackgroundSharing();
    expect(running).toBe(false);
    expect(readBackgroundJob()).toBeNull();
    await backgroundController.sync(RUN, MISSION);
    expect(running).toBe(true);
  });
});

describe('startBackgroundSharingFollowsApp', () => {
  let unfollow: () => void = () => {};
  const user = (id: string) => ({ ...({} as NonNullable<ReturnType<typeof useAccount.getState>['user']>), id });

  beforeEach(() => useAccount.setState({ ...DEFAULT_ACCOUNT, user: user('acct-1') }));
  afterEach(() => unfollow());
  const settle = () => new Promise((resolve) => setTimeout(resolve, 0));

  it('stops on sign-out, even with no map open', async () => {
    await backgroundController.sync(RUN, MISSION);
    unfollow = startBackgroundSharingFollowsApp();
    useAccount.setState({ user: null });
    await settle();
    expect(running).toBe(false);
  });

  it('stops on an account switch', async () => {
    await backgroundController.sync(RUN, MISSION);
    unfollow = startBackgroundSharingFollowsApp();
    useAccount.setState({ user: user('acct-2') });
    await settle();
    expect(running).toBe(false);
  });

  it('back in front, forgets the last background send, so the first fix after the next lock goes out at once', async () => {
    let onChange: (state: string) => void = () => {};
    jest.spyOn(AppState, 'addEventListener').mockImplementationOnce((_type, cb) => {
      onChange = cb as (state: string) => void;
      return { remove: jest.fn() } as unknown as ReturnType<typeof AppState.addEventListener>;
    });
    unfollow = startBackgroundSharingFollowsApp();
    writeBackgroundSent({ lat: 1, lon: 2, sentAtMs: 1000 });
    writeBackgroundFailed(2000);
    onChange('background');
    expect(readBackgroundSent()).toEqual({ lat: 1, lon: 2, sentAtMs: 1000 });
    onChange('active');
    expect(readBackgroundSent()).toBeNull();
    expect(readBackgroundFailed()).toBeNull();
  });

  it('keeps running when the same account is updated (a /me refresh)', async () => {
    await backgroundController.sync(RUN, MISSION);
    unfollow = startBackgroundSharingFollowsApp();
    useAccount.setState({ user: { ...user('acct-1'), email: 'new@example.com' } });
    await settle();
    expect(running).toBe(true);
  });
});

describe('a cold launch', () => {
  /** Loads the controller as a new process would, with native updates still running from before. */
  function launch(): { fresh: typeof import('./controller'); native: { start: jest.Mock; stop: jest.Mock }; isRunning: () => boolean } {
    let left = true;
    let fresh!: typeof import('./controller');
    let native!: { start: jest.Mock; stop: jest.Mock };
    jest.isolateModules(() => {
      // The registry is new: so are the native mocks.
      const loc = jest.requireMock<typeof import('expo-location')>('expo-location');
      native = { start: loc.startLocationUpdatesAsync as jest.Mock, stop: loc.stopLocationUpdatesAsync as jest.Mock };
      native.start.mockImplementation(async () => void (left = true));
      native.stop.mockImplementation(async () => void (left = false));
      (loc.hasStartedLocationUpdatesAsync as jest.Mock).mockImplementation(async () => left);
      fresh = jest.requireActual<typeof import('./controller')>('./controller');
    });
    return { fresh, native, isRunning: () => left };
  }

  it('stops updates left running from before (the system keeps them registered), before an open map starts them', async () => {
    const { fresh, native, isRunning } = launch();
    expect(fresh.jobInThisProcess()).toBeNull();
    await fresh.backgroundController.sync(RUN, MISSION);
    expect(native.stop).toHaveBeenCalledWith(BACKGROUND_TASK);
    expect(native.stop.mock.invocationCallOrder[0]).toBeLessThan(native.start.mock.invocationCallOrder[0]);
    expect(isRunning()).toBe(true);
  });

  it('with no map open, leaves them stopped', async () => {
    const { native, isRunning } = launch();
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(native.stop).toHaveBeenCalledWith(BACKGROUND_TASK);
    expect(isRunning()).toBe(false);
  });
});
