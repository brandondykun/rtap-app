import { router, useNavigation, useRoute } from 'expo-router';
import { useEffect, useRef, useState } from 'react';
import { AppState, type AppStateStatus } from 'react-native';

import { observeMissionNames } from '@/features/account/op-passes';
import { useMissionAccess } from '@/features/sharing/use-mission-access';
import { parseServerTime, useMissionRun } from '@/features/sharing/mission-run';
import { useObservable } from '@/hooks/use-observable';
import { useCommandContext } from '@/lib/db/command-context-provider';
import { normalizeDeg } from '@/lib/geo/units/angle';
import { useAccount } from '@/stores/account';
import { usePresence } from '@/stores/presence';
import { sharingOnIn, useLocationSharing } from '@/stores/location-sharing';
import { useTeammates } from '@/stores/teammates';

import { backgroundController, type BackgroundMission } from './background/controller';
import type { BackgroundInputs } from './background/decide';
import { useBackgroundPermissionWhile } from './background/permission';
import { openLiveSocket, type LiveSocket } from './live-socket';
import { shouldSend, type LiveFix, type SentFix } from './send-policy';
import { retryPendingLiveClearsWhenDue, runPendingLiveClears } from './sharing-switch';
import { noteOwnerStop, sharesIn, useOwnerStop } from './use-owner-stop';

/**
 * How often a connected map checks whether a send is due (a turn held back by the 2 s limit, the 15 s keepalive), and
 * an open map whether an owed DELETE's retry is due.
 */
const CHECK_MS = 1000;

type AppStateNow = 'active' | 'background' | 'inactive';
const appStateOf = (state: AppStateStatus | null | undefined): AppStateNow =>
  state === 'background' ? 'background' : state === 'inactive' ? 'inactive' : 'active';

/**
 * The app's state. Only `background` closes the connection: a brief iOS `inactive` (Control Center, a system prompt)
 * keeps it.
 */
function useAppStateNow(): AppStateNow {
  const [state, setState] = useState(() => appStateOf(AppState.currentState));
  useEffect(() => {
    const sub = AppState.addEventListener('change', (next) => setState(appStateOf(next)));
    return () => sub.remove();
  }, []);
  return state;
}

/** The mission map's route in the root stack (src/app/missions/[missionId].tsx). */
const MAP_ROUTE = 'missions/[missionId]';

/**
 * Where the map is in the stack. `covered`: another mission's map has opened over this one (directly, or from a sheet
 * over it such as Team's copy), so this map gives up its socket: one open map at a time. Sheets and pages over the map
 * (menu, Settings, Team) don't count: the map is still open under them, and its teammates stay live. `onTop`: nothing
 * is over it at all.
 */
function useMapPlace(): { covered: boolean; onTop: boolean } {
  const navigation = useNavigation();
  const { key } = useRoute();
  const [covered, setCovered] = useState(false);
  const [onTop, setOnTop] = useState(false);
  useEffect(() => {
    const check = () => {
      const routes = navigation.getState()?.routes ?? [];
      const at = routes.findIndex((route) => route.key === key);
      setCovered(at >= 0 && routes.slice(at + 1).some((route) => route.name === MAP_ROUTE));
      setOnTop(at >= 0 && at === routes.length - 1);
    };
    check();
    const stops = [navigation.addListener('state', check), navigation.addListener('blur', check), navigation.addListener('focus', check)];
    return () => stops.forEach((stop) => stop());
  }, [navigation, key]);
  return { covered, onTop };
}

type CurrentFix = { kind: 'none' } | { kind: 'manual' } | { kind: 'gps'; fix: LiveFix & { accuracy: number } };

/**
 * The position to share now: none yet, a manual one (never shared: it isn't where the person is), or the last GPS fix,
 * however old. A still phone's GPS reports nothing new, and one indoors may have lost it; either way the map is open,
 * so the keepalive sends the last fix again and teammates never see it dim. Dimming means the map is closed, the app
 * is in the background or the connection is gone.
 */
function currentFix(): CurrentFix {
  const { selfPosition, selfHeading } = usePresence.getState();
  if (!selfPosition) return { kind: 'none' };
  if (selfPosition.manual) return { kind: 'manual' };
  const fix = {
    lat: selfPosition.position.lat,
    lon: selfPosition.position.lon,
    heading: selfHeading === null ? null : normalizeDeg(selfHeading),
    accuracy: Math.max(0, selfPosition.accuracyM ?? 0),
    at: Math.round(selfPosition.timestamp),
  };
  return { kind: 'gps', fix };
}

/**
 * Live locations for the open mission's map: while it's a shared mission (owner or member), the file syncs, the
 * mission runs (as synced, see `useMissionRun`), the server has live locations on, the map screen is open (sheets and pages over it don't
 * matter; another mission's map over it does) and the app in the foreground, keeps one live socket open for it.
 * Teammates go into `useTeammates` (cleared whenever the socket closes); this phone's GPS position goes out
 * with the mission's location sharing switch on, as `shouldSend` allows, never while a DELETE for it is still owed.
 * Also follows the owner's stop (`useOwnerStop`, and the socket's `location_stopped`), and keeps background sharing
 * (`backgroundController`) running while this map is open, so it carries on when the app goes to the background, and
 * asks once for Always (the explanation sheet) when only While Using is allowed.
 */
export function useLiveLocations(missionId: string): void {
  const ctx = useCommandContext();
  const { role, joinedAt } = useMissionAccess(missionId);
  const runInfo = useMissionRun(missionId);
  const running = runInfo === null ? null : runInfo.state === 'running';
  const createdAt = runInfo?.run.createdAt ?? null;
  const joinedAtMs = parseServerTime(joinedAt);
  // Read by the socket's handlers: the latest without reopening it (updated before the socket's effect runs).
  const missionRef = useRef({ role, createdAt, joinedAtMs });
  useEffect(() => {
    missionRef.current = { role, createdAt, joinedAtMs };
  }, [role, createdAt, joinedAtMs]);
  useOwnerStop(missionId);
  const publicId = useAccount((s) => s.user?.public_id ?? null);
  const liveOn = useAccount((s) => s.user?.live_locations === true);
  // Behind on the Terms the server refuses the socket (4009): it opens once agreeing clears the flag.
  const termsOk = useAccount((s) => s.user?.needs_terms !== true);
  const { covered, onTop } = useMapPlace();
  const appState = useAppStateNow();
  const foreground = appState !== 'background';
  const connect = publicId !== null && liveOn && termsOk && ctx.synced && sharesIn(role) && running === true && !covered && foreground;

  // DELETEs still owed (any mission): tried when the map opens, the app comes back, or someone signs in, and then on
  // the 1 s tick once the backoff after the last failure has passed.
  const clearPending = useLocationSharing((s) => s.liveClearPending.length > 0);
  useEffect(() => {
    if (foreground && publicId !== null) void runPendingLiveClears();
  }, [foreground, publicId]);
  useEffect(() => {
    if (!foreground || publicId === null || !clearPending) return;
    const timer = setInterval(retryPendingLiveClearsWhenDue, CHECK_MS);
    return () => clearInterval(timer);
  }, [foreground, publicId, clearPending]);

  useEffect(() => {
    if (!connect) return;
    let socket: LiveSocket | null = null;
    let last: SentFix | null = null;

    /** This mission's switch is on and no DELETE for it is owed; false while its creation time isn't read. */
    const mayShare = (s: ReturnType<typeof useLocationSharing.getState>) => {
      const { createdAt: created } = missionRef.current;
      return created !== null && sharingOnIn(s, missionId, created) && !s.liveClearPending.includes(missionId);
    };
    const trySend = () => {
      const sharing = useLocationSharing.getState();
      if (!socket || !mayShare(sharing)) return;
      const now = Date.now();
      const current = currentFix();
      if (current.kind === 'manual') {
        // Switched to a manual position: take the last GPS fix down once, rather than leave it shown. The next GPS
        // fix goes out at once.
        if (last && socket.send({ type: 'stop' })) last = null;
        return;
      }
      if (current.kind === 'none') return;
      const { fix } = current;
      if (!shouldSend(last, fix, now)) return;
      const ackStop = sharing.byMission[missionId]?.ackStop ?? null;
      if (socket.send({ type: 'position', ...fix, source: 'live', ackStop })) last = { lat: fix.lat, lon: fix.lon, heading: fix.heading, at: fix.at, sentAtMs: now };
    };

    const timer = setInterval(trySend, CHECK_MS);
    const stopWatching = [
      usePresence.subscribe(trySend),
      useLocationSharing.subscribe((s, prev) => {
        const { createdAt: created } = missionRef.current;
        if (created === null) return;
        // Only this mission's switch: another mission's leaves this socket alone. (Not the state's `sharingOn`: it
        // reads the current state, so `prev`'s would too.)
        if (sharingOnIn(prev, missionId, created) && !sharingOnIn(s, missionId, created)) {
          socket?.send({ type: 'stop' });
          last = null;
        }
        // Turned on, or its owed DELETE went through (the server has nothing of this device): the current fix at once.
        const fresh = mayShare(s) && !mayShare(prev);
        if (!fresh) return;
        last = null;
        trySend();
      }),
    ];
    const stop = () => {
      clearInterval(timer);
      stopWatching.forEach((unsubscribe) => unsubscribe());
      useTeammates.getState().clear();
    };

    socket = openLiveSocket({
      missionId,
      onMessage: (message) => {
        const teammates = useTeammates.getState();
        switch (message.type) {
          case 'snapshot':
            teammates.replace(missionId, message.members, Date.now());
            // A new connection: the server may have nothing of this phone. An owed DELETE goes first.
            last = null;
            void runPendingLiveClears();
            trySend();
            return;
          case 'position': {
            const { type: _type, ...member } = message;
            teammates.upsert(missionId, member, Date.now());
            return;
          }
          case 'gone':
            teammates.remove(message.publicId);
            return;
          case 'location_stopped': {
            // The owner stopped everyone's sharing (now, or before a position this device sent without acknowledging
            // it): the switch turns off, which sends `stop`. The socket stays open; teammates stay shown.
            const { role: currentRole, createdAt: created, joinedAtMs: joined } = missionRef.current;
            if (created !== null && sharesIn(currentRole)) noteOwnerStop(missionId, message.at, created, currentRole, joined);
            return;
          }
        }
      },
      // Refused for good (removed, the mission stopped, live off): stays closed until something here changes. A stopped
      // mission's state arrives through sync, and it connects again once it runs.
      onFinalClose: () => {
        socket = null;
        stop();
      },
    });

    return () => {
      const current = socket;
      socket = null;
      current?.close();
      stop();
    };
  }, [connect, missionId, publicId]);

  // Background sharing: its updates start while the map is open in front (Android allows a foreground service to start
  // only then) and carry on in the background, where the task sends instead of the socket (see `shouldRunInBackground`).
  const accountId = useAccount((s) => s.user?.id ?? null);
  const sharingOn = useLocationSharing(
    (s) => createdAt !== null && sharingOnIn(s, missionId, createdAt) && !s.liveClearPending.includes(missionId),
  );
  // Read when the map opens and whenever the app comes back (it may have changed in Settings); unknown counts as none.
  const permission = useBackgroundPermissionWhile(appState === 'active');
  const names = useObservable(() => observeMissionNames(ctx.db, [missionId]), new Map<string, string>(), [ctx.db, missionId]);
  const name = names.get(missionId) ?? null;
  const synced = ctx.synced;
  const background = useRef<{ inputs: BackgroundInputs; mission: BackgroundMission | null } | null>(null);
  useEffect(() => {
    const inputs: BackgroundInputs = {
      signedIn: publicId !== null,
      accountId,
      missionId,
      role: sharesIn(role) ? role : 'local',
      running: running === true,
      liveAvailable: liveOn && synced,
      sharingOn,
      permission: permission ?? 'denied',
      mapOpen: !covered,
    };
    const mission: BackgroundMission | null = name !== null && createdAt !== null ? { name, createdAtMs: createdAt } : null;
    background.current = { inputs, mission };
    // Also on each change of the app's state: a new name or role while in the background is kept without a restart,
    // and back in front the controller refreshes the notification with it.
    void backgroundController.sync(inputs, mission);
  }, [publicId, accountId, missionId, role, running, liveOn, synced, sharingOn, permission, covered, name, createdAt, appState]);
  // Asked once on this device, at the first moment Always is useful: this running shared mission's map on top, in front,
  // its switch on, and only While Using allowed. The explanation sheet opens over the map; whatever the answer, it isn't
  // asked again (Team says how to allow Always later).
  const askedForAlways = useLocationSharing((s) => s.askedForAlways);
  const askForAlways =
    !askedForAlways &&
    permission === 'whenInUse' &&
    publicId !== null &&
    liveOn &&
    synced &&
    sharesIn(role) &&
    running === true &&
    sharingOn &&
    onTop &&
    appState === 'active';
  useEffect(() => {
    if (!askForAlways) return;
    useLocationSharing.getState().noteAskedForAlways();
    router.push({ pathname: '/team/background/[missionId]', params: { missionId } });
  }, [askForAlways, missionId]);
  // The map closing: its mission's background sharing (if any) stops.
  useEffect(
    () => () => {
      const last = background.current;
      if (last) void backgroundController.sync({ ...last.inputs, mapOpen: false }, last.mission);
    },
    [],
  );
}
