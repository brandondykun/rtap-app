import * as Location from 'expo-location';
import Storage from 'expo-sqlite/kv-store';
import { Platform } from 'react-native';

import { reportSuspect } from '@/lib/monitoring/sentry';
import { useAccount } from '@/stores/account';

import { BACKGROUND_NOTIFICATION_TITLE, backgroundNotificationBody } from '../messages';
import { shouldRunInBackground, type BackgroundInputs, type BackgroundSent } from './decide';

/** The background location task's name (`task.ts` defines it). */
export const BACKGROUND_TASK = 'rtap-background-location';

/**
 * What the background task needs to send: the mission, its name (the notification), its creation time (its switch's
 * default), the account that started it (signed out or switched since: it stops) and the role (a member sees the
 * owner's stop notice). Valid only in the process that started the updates (`jobInThisProcess`): kept in storage too,
 * but a process the system starts again without the map stops them.
 */
export type BackgroundJob = {
  missionId: string;
  missionName: string;
  missionCreatedAtMs: number;
  accountId: string;
  role: 'owner' | 'member';
};

/** The open map's mission, as read from its file: null until read. */
export type BackgroundMission = { name: string; createdAtMs: number };

const JOB_KEY = 'background-location-job';
const SENT_KEY = 'background-location-sent';

const isRecord = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null;

function readJson(key: string): unknown {
  try {
    const raw = Storage.getItemSync(key);
    return raw ? JSON.parse(raw) : null;
  } catch {
    return null;
  }
}

/** The job the background task is running, or null: none (stopped, or never started). */
export function readBackgroundJob(): BackgroundJob | null {
  const v = readJson(JOB_KEY);
  if (
    !isRecord(v) ||
    typeof v.missionId !== 'string' ||
    typeof v.missionName !== 'string' ||
    typeof v.missionCreatedAtMs !== 'number' ||
    typeof v.accountId !== 'string' ||
    (v.role !== 'owner' && v.role !== 'member')
  )
    return null;
  return { missionId: v.missionId, missionName: v.missionName, missionCreatedAtMs: v.missionCreatedAtMs, accountId: v.accountId, role: v.role };
}

/** The last background send, in memory; undefined until read from storage (a task woken in a new process). */
let sentMemo: BackgroundSent | null | undefined;

/** The last background send: kept in memory, and in storage so a task woken in a new process still follows the cadence. */
export function readBackgroundSent(): BackgroundSent | null {
  if (sentMemo !== undefined) return sentMemo;
  sentMemo = readStoredSent();
  return sentMemo;
}

function readStoredSent(): BackgroundSent | null {
  const v = readJson(SENT_KEY);
  if (!isRecord(v) || typeof v.lat !== 'number' || typeof v.lon !== 'number' || typeof v.sentAtMs !== 'number') return null;
  return { lat: v.lat, lon: v.lon, sentAtMs: v.sentAtMs };
}

export function writeBackgroundSent(sent: BackgroundSent | null): void {
  sentMemo = sent;
  try {
    if (sent) Storage.setItemSync(SENT_KEY, JSON.stringify(sent));
    else Storage.removeItemSync(SENT_KEY);
  } catch {
    // Only the cadence: the next fix goes out sooner than it would have.
  }
}

/** How often the system hands the task fixes (Android's update interval; batched at most this often in the background). */
export const BACKGROUND_UPDATE_INTERVAL_MS = 3000;

/**
 * The updates the task gets: high accuracy, every fix however small the move (no distance filter, so a still device
 * still wakes the task for the keepalive), Android's every 3 s, batched at most every 3 s in the background, never
 * paused (iOS), with the blue indicator on iOS and the notification on Android, whose service ends when the app is
 * swiped away (as iOS's updates do). The 15 m / 45 s / 2 s rules are the task's (`shouldSendBackground`).
 */
export function backgroundUpdateOptions(job: BackgroundJob, os: typeof Platform.OS = Platform.OS): Location.LocationTaskOptions {
  return {
    accuracy: Location.Accuracy.High,
    distanceInterval: 0,
    deferredUpdatesInterval: BACKGROUND_UPDATE_INTERVAL_MS,
    pausesUpdatesAutomatically: false,
    showsBackgroundLocationIndicator: true,
    ...(os === 'android' ? { timeInterval: BACKGROUND_UPDATE_INTERVAL_MS } : {}),
    foregroundService: {
      notificationTitle: BACKGROUND_NOTIFICATION_TITLE,
      notificationBody: backgroundNotificationBody(job.missionName),
      killServiceOnDestroy: true,
    },
  };
}

const sameJob = (a: BackgroundJob | null, b: BackgroundJob | null) =>
  a === b ||
  (a !== null &&
    b !== null &&
    a.missionId === b.missionId &&
    a.missionName === b.missionName &&
    a.missionCreatedAtMs === b.missionCreatedAtMs &&
    a.accountId === b.accountId &&
    a.role === b.role);

/** The job asked for last (what the queue ends in). */
let desired: BackgroundJob | null = null;
/** Starts and stops run one after the other, so the last one asked for is the one that holds. */
let queue: Promise<void> = Promise.resolve();
/** The job this process started the updates for; null in a process that didn't (the system started it again). */
let processJob: BackgroundJob | null = null;

/** The job the updates run for, if this process started them; null means they must stop. */
export function jobInThisProcess(): BackgroundJob | null {
  return processJob;
}

async function apply(job: BackgroundJob | null): Promise<void> {
  processJob = job;
  if (job) {
    try {
      Storage.setItemSync(JOB_KEY, JSON.stringify(job));
      writeBackgroundSent(null);
      await Location.startLocationUpdatesAsync(BACKGROUND_TASK, backgroundUpdateOptions(job));
    } catch (error) {
      reportSuspect('[live] background updates did not start', { error: String(error) });
      // Not running: the next sync tries again.
      if (desired === job) desired = null;
      await apply(null);
    }
    return;
  }
  try {
    Storage.removeItemSync(JOB_KEY);
    writeBackgroundSent(null);
    if (await Location.hasStartedLocationUpdatesAsync(BACKGROUND_TASK)) await Location.stopLocationUpdatesAsync(BACKGROUND_TASK);
  } catch (error) {
    reportSuspect('[live] background updates did not stop', { error: String(error) });
  }
}

function want(job: BackgroundJob | null): Promise<void> {
  if (sameJob(desired, job)) return queue;
  desired = job;
  queue = queue.then(() => apply(job));
  return queue;
}

/**
 * Follows the open map's inputs: starts the background updates when `shouldRunInBackground` holds (with the mission's
 * name and creation time read), and stops them when it doesn't for the mission running them, or for any mission once
 * signed out or another account is in. A map that isn't the open one (another mission's map over it) reports its own
 * mission closed, which leaves the open one's job alone.
 */
function sync(inputs: BackgroundInputs, mission: BackgroundMission | null): Promise<void> {
  const { accountId, missionId, role } = inputs;
  if (shouldRunInBackground(inputs) && mission && accountId !== null && missionId !== null && (role === 'owner' || role === 'member')) {
    return want({ missionId, missionName: mission.name, missionCreatedAtMs: mission.createdAtMs, accountId, role });
  }
  if (desired === null) return queue;
  if (!inputs.signedIn || accountId !== desired.accountId || missionId === desired.missionId) return want(null);
  return queue;
}

/** Stops the background updates and forgets the job (the task, on a refusal; the app, back in front or signed out). */
export function stopBackgroundSharing(): Promise<void> {
  desired = null;
  queue = queue.then(() => apply(null));
  return queue;
}

export const backgroundController = { sync, stop: stopBackgroundSharing };

/** From the root layout, with or without a map open: stops the background updates on sign-out or an account switch. */
export function startBackgroundSharingFollowsApp(): () => void {
  return useAccount.subscribe((s, prev) => {
    if ((s.user?.id ?? null) !== (prev.user?.id ?? null)) void stopBackgroundSharing();
  });
}

// Every launch (in front, or by the system without the UI) stops updates left running: the system keeps them
// registered across launches, but only the process whose open map started them may send. Queued first, so an open
// map's start comes after it.
void stopBackgroundSharing();
