import { refreshMe } from '@/features/account/refresh-me';
import { activeSubscription } from '@/features/account/subscription';
import { checkDepartures, departingInUpload, watchDepartures } from '@/features/sharing/departures';
import { keepLapsedEditsIn } from '@/features/sharing/lapsed-edits';
import { getApiUrl } from '@/lib/api/config';
import type { components } from '@/lib/api/schema';
import type { AppDb, AppDbTx } from '@/lib/db/app-db';
import { onSyncedFileActor } from '@/lib/db/app-command-context';
import { getAppDatabase, getOpenDatabaseFile, isOpenFileSynced, onAppDatabaseChange, onBeforeFileSwitch, switchOpenFileToSynced } from '@/lib/db/app-database';
import { createConnector, type MissionDeparting } from '@/lib/sync/connector';
import { appVersionKey } from '@/lib/sync/app-version';
import { clearConfirmedOriginals, copyMissions, retryRefusedRestores } from '@/lib/sync/first-copy';
import { checkRows, type RowProblem, type SyncLimits } from '@/lib/sync/limits';
import { pruneProblems, replaceProblems, type SyncProblem } from '@/lib/sync/problems';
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

/** The open file syncs only when it is the signed-in account's own and that account has an active subscription. */
export function shouldSync(s: SyncState): boolean {
  return s.user !== null && activeSubscription(s.user, s.now) !== null && s.openAccount?.userId === s.user.id;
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
 * Why the controller waits instead of running: the service has no sync (until the next foreground), the server
 * refused a pass for lack of a subscription (until the next foreground, or the subscription the phone knows changes),
 * or Fresh install stopped it (until the app reloads).
 */
let held: { reason: 'unavailable' } | { reason: 'lost'; expiresAt: string | null } | { reason: 'stopped' } | null = null;
/** The upload limits of the latest pass, for problem messages. */
let limits: SyncLimits | null = null;
/** The pre-check problems last shown, so a run repeated for the same file doesn't show them again until foreground. */
let shownPrecheck: string | null = null;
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
 * syncing or not: a lapsed member's phone learns of them only this way. `syncing`: the file is connected, so its member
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
    onSubscriptionLost: () => {
      const { user, now } = d.state();
      held = { reason: 'lost', expiresAt: activeSubscription(user, now)?.expires_at ?? null };
      void disconnect(d).catch(logError);
      // The Account screen shows the change.
      void d.refreshMe().catch(logError);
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
    // Edits to a shared mission made while the subscription had ended: kept in "<name> (copy)".
    onEditedWhileLapsed: async (tx: AppDbTx, missionId: string) => {
      const user = d.state().user;
      if (!user?.public_id) throw new Error('Upload kept: signed out');
      // The lapse as /me last said (just asked for): a later lapse gets a fresh copy.
      await keepLapsedEditsIn(tx, missionId, user.public_id, user.subscription_ended_at, Date.now());
    },
  };
}

/** The upload limits of the latest pass (null before one), for problem messages outside the controller. */
export function syncLimits(): SyncLimits | null {
  return limits;
}

const logError = (error: unknown) => console.error('[sync]', error);

const toProblem = (p: RowProblem, createdAt: number): SyncProblem => ({ ...p, detail: null, createdAt });

/** Copies whatever missions aren't copied yet: local work, so it runs whether or not the file can sync now. */
async function copyRest(db: AppDb): Promise<void> {
  try {
    await copyMissions(db);
  } catch (error) {
    // The file closed meanwhile (a switch): the next run copies.
    logError(error);
  }
}

/** After a round of uploads: drops the problems of rows gone since, then clears originals confirmed uploaded. */
async function tidy(db: AppDb): Promise<void> {
  await pruneProblems(db);
  await clearConfirmedOriginals(db);
}

/**
 * Connects the open file to sync when `shouldSync`, else disconnects. A synced file first gets whatever missions aren't
 * copied yet, synced or not: until they are, they're hidden. A file that doesn't sync yet first gets a pass (for the
 * upload limits) and has its rows checked: any row the server would refuse is recorded and shown, and the file stays
 * local until it's fixed. Otherwise it switches to the synced tables and copies every mission (the most recently opened
 * first) before open screens are told. Problems of rows gone since are dropped and originals confirmed uploaded are
 * cleared on connect and after each round of uploads. Stops wherever it is once the account, the open file or the
 * connection changes.
 */
export async function runSync(d: SyncDeps = deps): Promise<void> {
  if (held?.reason === 'stopped') {
    await disconnect(d);
    return;
  }
  const s = d.state();
  if (held?.reason === 'lost' && held.expiresAt !== (activeSubscription(s.user, s.now)?.expires_at ?? null)) held = null;
  if (isOpenFileSynced()) await copyRest(getAppDatabase());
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
      // The pass's limits, for the check; the connect gets its own pass.
      if (!(await connector.fetchCredentials()) || !limits) return;
    } catch (error) {
      // Offline: tried again on the next change or foreground.
      console.warn('[sync] no sync pass', error);
      return;
    }
    if (stale()) return;
    const now = Date.now();
    const problems = (await checkRows(db, limits)).map((p) => toProblem(p, now));
    await replaceProblems(db, problems);
    if (problems.length > 0) {
      const key = `${file}:${problems.map((p) => `${p.rowId}/${p.field}/${p.code}`).join(',')}`;
      if (key !== shownPrecheck) await toastProblems(db, problems, limits);
      shownPrecheck = key;
      return;
    }
    shownPrecheck = null;
    if (stale()) return;
    try {
      // The copy runs inside the switch, so it's done even if this run goes stale meanwhile.
      await switchOpenFileToSynced(file, copyRest);
    } catch (error) {
      // Another file opened meanwhile (it runs this again), or the schema couldn't change.
      if (!stale()) logError(error);
      return;
    }
  }

  if (stale()) return;
  // A copy cut short resumes before anything uploads; a row refused even restored gets another go after an update.
  await copyRest(db);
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
 * The app came to the foreground: a held controller tries again, pre-check problems are shown again, departures are
 * checked again, and a connection whose pass expired meanwhile reconnects.
 */
export async function syncOnForeground(): Promise<void> {
  if (held?.reason !== 'stopped') held = null;
  shownPrecheck = null;
  departuresChecked = null;
  // In the background the app can't renew its pass, and PowerSync reconnects with the one it kept: once that has expired
  // the server refuses it, and PowerSync waits 5 s before it fetches a new one. Reconnecting drops the kept pass, so the
  // new connection starts with a fresh one.
  if (connectedFile !== null && passExpiresAt !== null && passExpiresAt - PASS_MARGIN_MS <= deps.state().now) await disconnect().catch(logError);
  return requestSync();
}

/**
 * Development only (Fresh install): disconnects and stops syncing until the app reloads, so nothing uploads while the
 * files are deleted and the accounts forgotten. Resolves once disconnected.
 */
export async function stopSyncUntilReload(): Promise<void> {
  held = { reason: 'stopped' };
  await disconnect();
}

let expiryTimer: ReturnType<typeof setTimeout> | null = null;
// setTimeout's longest delay; a later expiry re-arms when it fires.
const MAX_DELAY = 2 ** 31 - 1;

/** Runs again when the subscription the phone knows ends, so an expired one disconnects on time. */
function armExpiry(): void {
  if (expiryTimer) clearTimeout(expiryTimer);
  expiryTimer = null;
  const { user, now } = deps.state();
  const sub = activeSubscription(user, now);
  // No end (a lifetime grant): nothing to wait for.
  if (!sub || sub.expires_at === null) return;
  expiryTimer = setTimeout(
    () => {
      armExpiry();
      void requestSync();
    },
    Math.min(Date.parse(sub.expires_at) - now + 1, MAX_DELAY),
  );
}

/**
 * Starts the controller once, at the root: it runs now and on every change of the signed-in user, the open account or
 * file, and when the subscription ends; disconnects before the app switches files; and stamps a synced file's records
 * with its account's public id. Foreground is `syncOnForeground`. Returns the stop, which disconnects.
 */
export function startSync(d: SyncDeps = appDeps): () => void {
  deps = d;
  generation = 0;
  connectedFile = null;
  held = null;
  limits = null;
  shownPrecheck = null;
  departuresChecked = null;
  onSyncedFileActor((file) => usePhoneAccounts.getState().accounts.find((a) => a.file === file)?.publicId ?? null);
  onBeforeFileSwitch(() => disconnect());
  const onChange = () => {
    armExpiry();
    void requestSync();
  };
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
    if (expiryTimer) clearTimeout(expiryTimer);
    expiryTimer = null;
    onBeforeFileSwitch(null);
    onSyncedFileActor(null);
    void disconnect().catch(logError);
  };
}
