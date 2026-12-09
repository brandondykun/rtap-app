import * as Location from 'expo-location';
import { AppState, type AppStateStatus } from 'react-native';

import * as sentry from '@/lib/monitoring/sentry';
import { DEFAULT_ACCOUNT, useAccount } from '@/stores/account';

import {
  BACKGROUND_TASK,
  backgroundController,
  backgroundUpdateOptions,
  readBackgroundJob,
  readBackgroundSent,
  startBackgroundSharingFollowsApp,
  stopBackgroundSharing,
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
  appState: 'background',
};
const MISSION = { name: 'Ridgeline', createdAtMs: 1_699_000_000_000 };
const JOB: BackgroundJob = { missionId: 'm-1', missionName: 'Ridgeline', missionCreatedAtMs: 1_699_000_000_000, accountId: 'acct-1', role: 'member' };

/** Native updates as the mocks see them: started by `start`, ended by `stop`. */
let running = false;

beforeEach(async () => {
  start.mockReset().mockImplementation(async () => void (running = true));
  stop.mockReset().mockImplementation(async () => void (running = false));
  hasStarted.mockReset().mockImplementation(async () => running);
  await stopBackgroundSharing();
  running = false;
  start.mockClear();
  stop.mockClear();
});

describe('backgroundUpdateOptions', () => {
  it('asks for high accuracy every 15 m, unpaused, with the iOS indicator and the Android notification', () => {
    expect(backgroundUpdateOptions(JOB, 'ios')).toEqual({
      accuracy: Location.Accuracy.High,
      distanceInterval: 15,
      deferredUpdatesInterval: 0,
      pausesUpdatesAutomatically: false,
      showsBackgroundLocationIndicator: true,
      foregroundService: {
        notificationTitle: 'Sharing your location',
        notificationBody: 'With Ridgeline. Open RTAP to stop.',
        killServiceOnDestroy: true,
      },
    });
  });

  it('wakes a still Android device every 45 s', () => {
    expect(backgroundUpdateOptions(JOB, 'android')).toEqual({ ...backgroundUpdateOptions(JOB, 'ios'), timeInterval: 45_000 });
  });
});

describe('backgroundController.sync', () => {
  it('starts the updates and keeps the job for the task once the decision holds', async () => {
    await backgroundController.sync(RUN, MISSION);
    expect(start).toHaveBeenCalledTimes(1);
    expect(start).toHaveBeenCalledWith(BACKGROUND_TASK, backgroundUpdateOptions(JOB, 'ios'));
    expect(readBackgroundJob()).toEqual(JOB);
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

  it('does not start before the mission name and creation time are read', async () => {
    await backgroundController.sync(RUN, null);
    expect(start).not.toHaveBeenCalled();
  });

  it.each<[string, Partial<BackgroundInputs>]>([
    ['the mission stops running', { running: false }],
    ['the switch turns off', { sharingOn: false }],
    ['the map closes', { mapOpen: false }],
    ['the app comes back in front', { appState: 'active' }],
    ['permission drops to while in use', { permission: 'whenInUse' }],
    ['sign-out', { signedIn: false, accountId: null }],
  ])('stops the updates and forgets the job when %s', async (_name, change) => {
    await backgroundController.sync(RUN, MISSION);
    await backgroundController.sync({ ...RUN, ...change }, MISSION);
    expect(stop).toHaveBeenCalledWith(BACKGROUND_TASK);
    expect(running).toBe(false);
    expect(readBackgroundJob()).toBeNull();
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
    const second = backgroundController.sync({ ...RUN, appState: 'active' }, MISSION);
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
    await backgroundController.sync({ ...RUN, appState: 'active' }, MISSION);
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
  let appStateCb: ((s: AppStateStatus) => void) | null = null;
  let unfollow: () => void = () => {};
  const user = (id: string) => ({ ...({} as NonNullable<ReturnType<typeof useAccount.getState>['user']>), id });

  beforeEach(() => {
    Object.defineProperty(AppState, 'currentState', { value: 'background', configurable: true, writable: true });
    jest.spyOn(AppState, 'addEventListener').mockImplementation((_t, cb) => {
      appStateCb = cb as (s: AppStateStatus) => void;
      return { remove: () => (appStateCb = null) } as never;
    });
    useAccount.setState({ ...DEFAULT_ACCOUNT, user: user('acct-1') });
  });
  afterEach(() => {
    unfollow();
    jest.restoreAllMocks();
  });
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

  it('keeps running when the same account is updated (a /me refresh)', async () => {
    await backgroundController.sync(RUN, MISSION);
    unfollow = startBackgroundSharingFollowsApp();
    useAccount.setState({ user: { ...user('acct-1'), email: 'new@example.com' } });
    await settle();
    expect(running).toBe(true);
  });

  it('stops whenever the app comes to the front (the live socket takes over), with or without a map', async () => {
    await backgroundController.sync(RUN, MISSION);
    unfollow = startBackgroundSharingFollowsApp();
    appStateCb?.('active');
    await settle();
    expect(running).toBe(false);
  });

  it('stops updates left from before a launch in front (the system keeps them registered)', async () => {
    running = true;
    Object.defineProperty(AppState, 'currentState', { value: 'active', configurable: true, writable: true });
    unfollow = startBackgroundSharingFollowsApp();
    await settle();
    expect(stop).toHaveBeenCalledWith(BACKGROUND_TASK);
    expect(running).toBe(false);
  });

  it('leaves them alone at a launch in the background (the task woke the app)', async () => {
    running = true;
    unfollow = startBackgroundSharingFollowsApp();
    await settle();
    expect(running).toBe(true);
  });
});
