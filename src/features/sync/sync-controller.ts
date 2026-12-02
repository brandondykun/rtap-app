import { refreshMe } from '@/features/account/refresh-me';
import { checkDepartures, departingInUpload, watchDepartures } from '@/features/sharing/departures';
import { keepLapsedEditsIn, keepNotRunningEditsIn } from '@/features/sharing/lapsed-edits';
import { getApiUrl } from '@/lib/api/config';
import type { components } from '@/lib/api/schema';
import type { AppDb, AppDbTx } from '@/lib/db/app-db';
import { onSyncedFileActor } from '@/lib/db/app-command-context';
import { getAppDatabase, getOpenDatabaseFile, isOpenFileSynced, onAppDatabaseChange, onBeforeFileSwitch, switchOpenFileToSynced } from '@/lib/db/app-database';
import { createConnector, type KeptInCopy, type MissionDeparting } from '@/lib/sync/connector';
import { appVersionKey } from '@/lib/sync/app-version';
import { clearConfirmedOriginals, retryRefusedRestores, unshareMission } from '@/lib/sync/first-copy';
import type { SyncLimits } from '@/lib/sync/limits';
import { pruneProblems, type SyncProblem } from '@/lib/sync/problems';
import { connectOpenFile, disconnectSync } from '@/lib/sync/session';
import { useAccount } from '@/stores/account';
import { openAccount, type PhoneAccount, usePhoneAccounts } from '@/stores/phone-accounts';
import { useSyncConnection } from '@/stores/sync-connection';

import { toastProblems } from './problem-toast';

type User = components['schemas']['User'];
type Connector = ReturnType<typeof createConnector>;

/** What decides whether the open file syncs. */
export type SyncState = { user: User | null; openAccount: PhoneAccount | null; now: number };

/** What the controller acts through; tests replace the connection to the sync service. */
export type SyncDeps = {
  state(): SyncState;
  /** Connects `file` if it is still the open file (false if not); `onUploaded` after each round of uploads. */
  connect(file: string, connector: Connector, onUploaded: () => void): Promise<boolean>;
  disconnect(): Promise<void>;
  refreshMe(): Promise<void>;
};

/**
 * The open file syncs when it is the signed-in account's own and its email is confirmed: no subscription is needed, since
 * only shared missions upload and only their host pays. Personal missions stay on the phone.
 */
export function shouldSync(s: SyncState): boolean {
  return s.user !== null && s.user.email_confirmed && s.openAccount?.userId === s.user.id;
}

const appDeps: SyncDeps = {
  state: () => ({ user: useAccount.getState().user, openAccount: openAccount(usePhoneAccounts.getState()), now: Date.now() }),
  // Whether the connection is up, for Activity's line while changes wait.
  connect: (file, connector, onUploaded) => connectOpenFile(file, connector, onUploaded, (connected) => useSyncConnection.setState({ connected })),
  disconnect: disconnectSync,
  refreshMe,
};

let deps: SyncDeps = appDeps;
/** Bumped by every disconnect: a run started before it stops at its next step. */
let generation = 0;
/** The file connected to sync, null when none. */
let connectedFile: string | null = null;
/**
 * Why the controller waits instead of running: the service has no sync (until the next foreground), the app is in the
 * background (until the next foreground), or Fresh install stopped it (until the app reloads).
 */
let held: { reason: 'unavailable' } | { reason: 'background' } | { reason: 'stopped' } | null = null;
/** The upload limits of the latest pass, for problem messages. */
let limits: SyncLimits | null = null;
/** When the connection's latest pass expires (ms), null when not connected or none yet. */
let passExpiresAt: number | null = null;
/** A pass this close to expiring counts as expired when the app comes back: it would expire as the stream starts. */
const PASS_MARGIN_MS = 10_000;
let running: Promise<void> | null = null;
let runAgain = false;
/** Stops the connected file's watch of departures. */
let stopDepartures: (() => void) | null = null;
/** The file and account departures were last checked for (on start, a change of either, and each foreground). */
let departuresChecked: string | null = null;

/** Disconnects, and stops any run under way at its next step. Rows and the upload queue stay. */
async function disconnect(d: SyncDeps = deps): Promise<void> {
  generation += 1;
  connectedFile = null;
  passExpiresAt = null;
  stopDepartures?.();
  stopDepartures = null;
  await d.disconnect();
}

/**
 * Asks the server for the account's departures once per file, account and sync state until the next foreground,
 * syncing or not: a phone that doesn't sync learns of them only this way. `syncing`: the file is connected, so its member
 * rows are current (a rejoined mission may be shown again). Only for the signed-in account's own file.
 */
function checkOpenFileDepartures(s: SyncState, syncing: boolean): void {
  const file = s.openAccount?.file ?? null;
  if (!s.user || file === null || s.openAccount?.userId !== s.user.id || getOpenDatabaseFile() !== file || getApiUrl() === null) return;
  const key = `${file}:${s.user.public_id}:${syncing ? 'syncing' : 'local'}`;
  if (departuresChecked === key) return;
  departuresChecked = key;
  void checkDepartures(getAppDatabase(), s.user.public_id, { syncing })
    .then((listed) => {
      // Couldn't ask (offline): the next run asks again.
      if (listed === null && departuresChecked === key) departuresChecked = null;
    })
    .catch(logError);
}

/** The connector's hooks for `file`, open as `db`. */
function hooks(d: SyncDeps, file: string, db: AppDb) {
  return {
    ownsFile: () => {
      const { user, openAccount: account } = d.state();
      return user !== null && account?.userId === user.id && account.file === file && getOpenDatabaseFile() === file;
    },
    onUnavailable: () => {
      held = { reason: 'unavailable' };
      void disconnect(d).catch(logError);
    },
    // The connector has already recorded them, in its own file (which may no longer be the open one).
    onProblems: (problems: SyncProblem[]) => void toastProblems(db, problems, limits).catch(logError),
    onLimits: (next: SyncLimits) => {
      limits = next;
    },
    onPass: (expiresAt: number) => {
      passExpiresAt = expiresAt;
    },
    // The departure copy keeps this phone's queued edits of a mission the account left (e.g. on its other phone), unless
    // no copy is kept (force removed, or left without one): then they go with the mission.
    onMissionDeparting: async (tx: AppDbTx, missionId: string, departing: MissionDeparting) => {
      const publicId = d.state().user?.public_id;
      if (!publicId) throw new Error('Upload kept: signed out');
      await departingInUpload(tx, missionId, publicId, Date.now(), departing);
    },
    // Its notice takes the reason the server recorded.
    onDeparted: () => {
      const publicId = d.state().user?.public_id;
      if (publicId) void checkDepartures(db, publicId, { syncing: true }).catch(logError);
    },
    // The copy's ids follow the lapse /me says: asked for first, so a stale /me never reuses an earlier lapse's ids
    // (a copy the user deleted would then swallow this lapse's edits). Offline: the lapse the phone knows.
    beforeEditedWhileLapsed: () => d.refreshMe(),
    // A mission the server never took (shared with no subscription or Op Pass): personal again, as it is now.
    onNotShared: async (tx: AppDbTx, missionId: string) => {
      await unshareMission(tx, missionId);
    },
    // Edits that can't count on the server, kept in "<name> (copy)": a member's to a mission that wasn't running (one copy
    // per mission), or made while nothing paid for it (one copy per lapse): the owner's to their frozen mission
    // (`not_covered`), or the older `edited_while_lapsed`.
    onEditedWhileLapsed: async (tx: AppDbTx, missionId: string, reason: KeptInCopy) => {
      const user = d.state().user;
      if (!user?.public_id) throw new Error('Upload kept: signed out');
      if (reason === 'mission_not_running') {
        await keepNotRunningEditsIn(tx, missionId, user.public_id, Date.now());
        return;
      }
      // The lapse as /me last said (just asked for): a later lapse gets a fresh copy. A mission is either the account's
      // own (`not_covered`) or someone else's (`edited_while_lapsed`), so the two never share a copy.
      await keepLapsedEditsIn(tx, missionId, user.public_id, user.subscription_ended_at, Date.now());
    },
  };
}

/** The upload limits of the latest pass (null before one), for problem messages outside the controller. */
export function syncLimits(): SyncLimits | null {
  return limits;
}

const logError = (error: unknown) => console.error('[sync]', error);

/** After a round of uploads: drops the problems of rows gone since, then clears originals confirmed uploaded. */
async function tidy(db: AppDb): Promise<void> {
  await pruneProblems(db);
  await clearConfirmedOriginals(db);
}

/**
 * Connects the open file to sync when `shouldSync`, else disconnects. A file that doesn't sync yet first switches to the
 * synced tables: its missions stay personal (local), and only one the person shares is copied across and uploads.
 * Problems of rows gone since are dropped and originals confirmed uploaded are cleared on connect and after each round
 * of uploads. Stops wherever it is once the account, the open file or the connection changes.
 */
export async function runSync(d: SyncDeps = deps): Promise<void> {
  if (held?.reason === 'stopped') {
    await disconnect(d);
    return;
  }
  const s = d.state();
  const file = s.openAccount?.file ?? null;
  // Its account's file not open yet: the switch runs this again.
  if (held || getApiUrl() === null || !shouldSync(s) || file === null || getOpenDatabaseFile() !== file) {
    checkOpenFileDepartures(s, false);
    await disconnect(d);
    return;
  }
  if (connectedFile === file) {
    checkOpenFileDepartures(s, true);
    return;
  }

  const gen = generation;
  const stale = () => gen !== generation || getOpenDatabaseFile() !== file || !shouldSync(d.state());
  const db = getAppDatabase();
  const connector = createConnector(hooks(d, file, db));

  if (!isOpenFileSynced()) {
    try {
      await switchOpenFileToSynced(file);
    } catch (error) {
      // Another file opened meanwhile (it runs this again), or the schema couldn't change.
      if (!stale()) logError(error);
      return;
    }
  }

  if (stale()) return;
  // A row refused even restored gets another go after an update.
  await retryRefusedRestores(db, appVersionKey());
  if (stale()) return;
  // Set before connecting, with no step between: a disconnect from here on undoes it.
  connectedFile = file;
  const connected = await d.connect(file, connector, () => void tidy(db).catch(logError));
  if (!connected) {
    if (connectedFile === file) connectedFile = null;
    return;
  }
  // Departures this file sees through sync: a disconnect (any change of account, file or connection) stops it.
  const publicId = d.state().user?.public_id;
  if (publicId && connectedFile === file) {
    stopDepartures?.();
    stopDepartures = watchDepartures(db, publicId);
    checkOpenFileDepartures(d.state(), true);
  }
  await tidy(db);
}

/** Runs `runSync`, one run at a time: a request made during a run runs it once more after. Resolves when idle. */
export function requestSync(): Promise<void> {
  if (running) {
    runAgain = true;
    return running;
  }
  running = (async () => {
    do {
      runAgain = false;
      try {
        await runSync();
      } catch (error) {
        logError(error);
      }
    } while (runAgain);
    running = null;
  })();
  return running;
}

/**
 * The app came to the foreground: a held controller tries again, departures are
 * checked again, and a connection whose pass expired meanwhile reconnects.
 */
export async function syncOnForeground(): Promise<void> {
  if (held?.reason !== 'stopped') held = null;
  departuresChecked = null;
  // In the background the app can't renew its pass, and PowerSync reconnects with the one it kept: once that has expired
  // the server refuses it, and PowerSync waits 5 s before it fetches a new one. Reconnecting drops the kept pass, so the
  // new connection starts with a fresh one.
  if (connectedFile !== null && passExpiresAt !== null && passExpiresAt - PASS_MARGIN_MS <= deps.state().now) await disconnect().catch(logError);
  return requestSync();
}

/**
 * The app went to the background: disconnects, so no connection is held open (and no battery spent) while nobody looks.
 * Rows and the upload queue stay; the next foreground connects again and uploads what waited.
 */
export async function syncOnBackground(): Promise<void> {
  if (held?.reason === 'stopped') return;
  held = { reason: 'background' };
  await disconnect();
}

/**
 * Development only (Fresh install): disconnects and stops syncing until the app reloads, so nothing uploads while the
 * files are deleted and the accounts forgotten. Resolves once disconnected.
 */
export async function stopSyncUntilReload(): Promise<void> {
  held = { reason: 'stopped' };
  await disconnect();
}

/**
 * Starts the controller once, at the root: it runs now and on every change of the signed-in user, the open account or
 * file; disconnects before the app switches files; and stamps a synced file's records
 * with its account's public id. Foreground is `syncOnForeground`. Returns the stop, which disconnects.
 */
export function startSync(d: SyncDeps = appDeps): () => void {
  deps = d;
  generation = 0;
  connectedFile = null;
  held = null;
  limits = null;
  departuresChecked = null;
  onSyncedFileActor((file) => usePhoneAccounts.getState().accounts.find((a) => a.file === file)?.publicId ?? null);
  onBeforeFileSwitch(() => disconnect());
  const onChange = () => void requestSync();
  const stops = [
    useAccount.subscribe((state, prev) => {
      if (state.user !== prev.user) onChange();
    }),
    usePhoneAccounts.subscribe((state, prev) => {
      const [next, before] = [openAccount(state), openAccount(prev)];
      if (next?.userId !== before?.userId || next?.file !== before?.file) onChange();
    }),
    onAppDatabaseChange(() => void requestSync()),
  ];
  onChange();
  return () => {
    stops.forEach((stop) => stop());
    onBeforeFileSwitch(null);
    onSyncedFileActor(null);
    void disconnect().catch(logError);
  };
}
