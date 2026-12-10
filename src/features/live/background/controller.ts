import * as Location from 'expo-location';
import Storage from 'expo-sqlite/kv-store';
import { AppState, Platform } from 'react-native';

import { reportSuspect } from '@/lib/monitoring/sentry';
import { useAccount } from '@/stores/account';

import { appInFront } from '../app-in-front';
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

/** When the task's last attempt to send failed (this process only; cleared by a success, a start or a stop). */
let failedAtMs: number | null = null;

export function readBackgroundFailed(): number | null {
  return failedAtMs;
}

export function writeBackgroundFailed(atMs: number | null): void {
  failedAtMs = atMs;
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

/** The same mission, for the same account: a new name or role only changes the job's details. */
const sameMission = (a: BackgroundJob, b: BackgroundJob) =>
  a.missionId === b.missionId && a.missionCreatedAtMs === b.missionCreatedAtMs && a.accountId === b.accountId;

const sameJob = (a: BackgroundJob | null, b: BackgroundJob | null) =>
  a === b || (a !== null && b !== null && sameMission(a, b) && a.missionName === b.missionName && a.role === b.role);

/** The job asked for last (what the queue ends in). */
let desired: BackgroundJob | null = null;
/** Starts and stops run one after the other, so the last one asked for is the one that holds. */
let queue: Promise<void> = Promise.resolve();
/**
 * The job this process runs the updates for (the task reads it); null in a process that didn't start them (the system
 * started it again). Its name and role may be newer than the running updates' (`started`).
 */
let processJob: BackgroundJob | null = null;
/** The job the running updates were started with (their notification's text); null when none run. */
let started: BackgroundJob | null = null;

/** The job the updates run for, if this process started them; null means they must stop. */
export function jobInThisProcess(): BackgroundJob | null {
  return processJob;
}

function storeJob(job: BackgroundJob): void {
  Storage.setItemSync(JOB_KEY, JSON.stringify(job));
}

async function apply(job: BackgroundJob | null): Promise<void> {
  processJob = job;
  started = null;
  failedAtMs = null;
  if (job) {
    try {
      storeJob(job);
      writeBackgroundSent(null);
      await Location.startLocationUpdatesAsync(BACKGROUND_TASK, backgroundUpdateOptions(job));
      started = job;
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

/** A new name or role for the running mission, kept without restarting the updates. */
function updateInPlace(job: BackgroundJob): void {
  if (processJob === null || !sameMission(processJob, job)) {
    // Its start failed meanwhile: nothing runs to update, and the next sync in front starts it.
    if (desired === job) desired = null;
    return;
  }
  processJob = job;
  try {
    storeJob(job);
  } catch {
    // Informational only: the task reads the job in memory.
  }
}

function want(job: BackgroundJob | null): Promise<void> {
  const inFront = appInFront();
  // A new name or role while not in front (the owner renamed the mission, a role changed): a restart there would be
  // refused on Android (a foreground service starts only in front) and end the sharing, so the running updates carry
  // on with the new details; their notification's text is refreshed once the app is back in front.
  if (job !== null && desired !== null && sameMission(desired, job) && !inFront) {
    if (sameJob(desired, job)) return queue;
    desired = job;
    queue = queue.then(() => updateInPlace(job));
    return queue;
  }
  // Back in front after such a change: started again, so the notification names the mission as it is now.
  const stale = job !== null && started !== null && processJob !== null && !sameJob(started, processJob) && sameJob(processJob, job);
  if (sameJob(desired, job) && !stale) return queue;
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

/**
 * From the root layout, with or without a map open: stops the background updates on sign-out or an account switch, and
 * forgets the last background send whenever the app is back in front (the live socket sends then), so the first fix
 * after the device is next locked goes out at once instead of waiting out the 45 s keepalive from the last time.
 */
export function startBackgroundSharingFollowsApp(): () => void {
  const unsubscribe = useAccount.subscribe((s, prev) => {
    if ((s.user?.id ?? null) !== (prev.user?.id ?? null)) void stopBackgroundSharing();
  });
  const appState = AppState.addEventListener('change', (state) => {
    if (state !== 'active') return;
    writeBackgroundSent(null);
    writeBackgroundFailed(null);
  });
  return () => {
    unsubscribe();
    appState.remove();
  };
}

// Every launch (in front, or by the system without the UI) stops updates left running: the system keeps them
// registered across launches, but only the process whose open map started them may send. Queued first, so an open
// map's start comes after it.
void stopBackgroundSharing();
