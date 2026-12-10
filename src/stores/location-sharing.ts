import Storage from 'expo-sqlite/kv-store';
import { create } from 'zustand';
import { createJSONStorage, persist, type StateStorage } from 'zustand/middleware';

import { parseServerTime } from '@/features/sharing/mission-run';

/**
 * Per-mission location sharing. `ackStop` / `lastStop` are the server's stop times exactly as received
 * (they are echoed back to the server); every comparison parses them, never touching the device clock.
 */
export type MissionSharing = {
  on: boolean;
  /** The newest owner stop this device has acknowledged (by turning sharing on). */
  ackStop: string | null;
  /** The newest owner stop seen, from sync, a socket message or a 409. */
  lastStop: string | null;
};

type State = {
  byMission: Record<string, MissionSharing>;
  /** ms; set once when the old all-missions setting was off: missions created before it start off. */
  legacyOffBefore: number | null;
  /**
   * Missions whose position this device still has to clear on the server (sharing turned off there while it couldn't
   * be reached): each gets a `DELETE /missions/{id}/position/` until it succeeds. Nothing is sent to them meanwhile.
   */
  liveClearPending: string[];
  /**
   * Missions whose owner's-stop notice this member hasn't seen yet: the stop turned their switch off while the app
   * wasn't in front (a locked device), where a toast would time out unseen. Shown once when the app is next in front.
   */
  stopNoticePending: string[];
  addStopNotice: (missionId: string) => void;
  /** Returns the pending notices' missions and clears them. */
  takeStopNotices: () => string[];
  /** Set when the explanation sheet before asking for Always is shown (whatever the answer): it is never shown again. */
  askedForAlways: boolean;
  noteAskedForAlways: () => void;
  addClearPending: (missionId: string) => void;
  removeClearPending: (missionId: string) => void;
  sharingOn: (missionId: string, missionCreatedAtMs: number) => boolean;
  setMissionSharing: (missionId: string, on: boolean, knownStop: string | null) => void;
  /**
   * Returns true when this stop turned sharing off (the caller shows the notice). `joinedAtMs`: when this user joined
   * the mission, if known; a stop before it was never theirs, so it is acknowledged silently and the switch is left as is.
   */
  noteStop: (missionId: string, stoppedAt: string, missionCreatedAtMs: number, joinedAtMs?: number | null) => boolean;
};

const NAME = 'location-sharing';

/**
 * Whether sharing is on in a mission, in a given state (the store's `sharingOn` reads the current one; a subscriber
 * compares the previous one with this): the entry's `on`; with none, off only for a mission created before the old
 * all-missions setting was found off.
 */
export function sharingOnIn(
  state: Pick<State, 'byMission' | 'legacyOffBefore'>,
  missionId: string,
  missionCreatedAtMs: number,
): boolean {
  const entry = state.byMission[missionId];
  if (entry) return entry.on;
  return !(state.legacyOffBefore !== null && missionCreatedAtMs < state.legacyOffBefore);
}

const syncStorage: StateStorage = {
  getItem: (key) => Storage.getItemSync(key),
  setItem: (key, value) => Storage.setItemSync(key, value),
  removeItem: (key) => void Storage.removeItemSync(key),
};

/** The later of two server times (as received); an unparseable one loses. */
function latest(...times: (string | null)[]): string | null {
  let best: string | null = null;
  let bestMs = -Infinity;
  for (const t of times) {
    const ms = parseServerTime(t);
    if (t !== null && ms !== null && ms > bestMs) {
      best = t;
      bestMs = ms;
    }
  }
  return best;
}

const stopOrNull = (v: unknown): string | null =>
  typeof v === 'string' && parseServerTime(v) !== null ? v : null;

/** The old all-missions `shareLocation` setting, read straight from settings' storage; true when it was off. */
function legacyShareLocationWasOff(): boolean {
  try {
    const raw = syncStorage.getItem('settings') as string | null;
    return raw ? JSON.parse(raw)?.state?.shareLocation === false : false;
  } catch {
    return false;
  }
}

/** Validates persisted values field by field; anything invalid keeps the current value. */
function mergePersisted(persisted: unknown, current: State): State {
  const hasOwn = persisted !== null && typeof persisted === 'object';
  const p = (hasOwn ? persisted : {}) as Record<string, unknown>;
  const byMission: Record<string, MissionSharing> = {};
  if (p.byMission && typeof p.byMission === 'object') {
    for (const [id, e] of Object.entries(p.byMission as Record<string, unknown>)) {
      if (!e || typeof e !== 'object') continue;
      const r = e as Record<string, unknown>;
      byMission[id] = {
        on: typeof r.on === 'boolean' ? r.on : true,
        ackStop: stopOrNull(r.ackStop),
        lastStop: stopOrNull(r.lastStop),
      };
    }
  }
  const legacy = p.legacyOffBefore;
  const ids = (v: unknown) => (Array.isArray(v) ? [...new Set(v.filter((id): id is string => typeof id === 'string'))] : []);
  return {
    ...current,
    byMission,
    liveClearPending: ids(p.liveClearPending),
    stopNoticePending: ids(p.stopNoticePending),
    askedForAlways: p.askedForAlways === true,
    legacyOffBefore:
      typeof legacy === 'number' && Number.isFinite(legacy)
        ? legacy
        : hasOwn
          ? null
          : legacyShareLocationWasOff()
            ? Date.now()
            : null,
  };
}

export const useLocationSharing = create<State>()(
  persist(
    (set, get) => ({
      byMission: {},
      legacyOffBefore: null,
      liveClearPending: [],
      askedForAlways: false,
      stopNoticePending: [],
      addStopNotice: (missionId) => {
        const pending = get().stopNoticePending;
        if (!pending.includes(missionId)) set({ stopNoticePending: [...pending, missionId] });
      },
      takeStopNotices: () => {
        const pending = get().stopNoticePending;
        if (pending.length > 0) set({ stopNoticePending: [] });
        return pending;
      },
      noteAskedForAlways: () => set({ askedForAlways: true }),
      addClearPending: (missionId) => {
        const pending = get().liveClearPending;
        if (!pending.includes(missionId)) set({ liveClearPending: [...pending, missionId] });
      },
      removeClearPending: (missionId) => set({ liveClearPending: get().liveClearPending.filter((id) => id !== missionId) }),
      sharingOn: (missionId, missionCreatedAtMs) => sharingOnIn(get(), missionId, missionCreatedAtMs),
      setMissionSharing: (missionId, on, knownStop) => {
        const entry = get().byMission[missionId];
        const next: MissionSharing = on
          ? {
              on,
              ackStop: latest(knownStop, entry?.lastStop ?? null, entry?.ackStop ?? null),
              lastStop: latest(knownStop, entry?.lastStop ?? null),
            }
          : { on, ackStop: entry?.ackStop ?? null, lastStop: latest(knownStop, entry?.lastStop ?? null) };
        set({ byMission: { ...get().byMission, [missionId]: next } });
      },
      noteStop: (missionId, stoppedAt, missionCreatedAtMs, joinedAtMs) => {
        const stopMs = parseServerTime(stoppedAt);
        if (stopMs === null) return false;
        const entry = get().byMission[missionId];
        const lastStop = latest(stoppedAt, entry?.lastStop ?? null);
        const wasOn = get().sharingOn(missionId, missionCreatedAtMs);
        if (joinedAtMs != null && joinedAtMs > stopMs) {
          // Stopped before this user joined: not theirs. Acknowledged (the server takes any ack at or after the stop),
          // so their positions go out; the switch stays as it is, with no notice.
          const ackStop = latest(stoppedAt, entry?.ackStop ?? null);
          set({ byMission: { ...get().byMission, [missionId]: { on: entry?.on ?? wasOn, ackStop, lastStop } } });
          return false;
        }
        const ackMs = parseServerTime(entry?.ackStop);
        const isNew = ackMs === null || stopMs > ackMs;
        const turnOff = isNew && wasOn;
        set({
          byMission: {
            ...get().byMission,
            [missionId]: { on: turnOff ? false : (entry?.on ?? wasOn), ackStop: entry?.ackStop ?? null, lastStop },
          },
        });
        return turnOff;
      },
    }),
    {
      name: NAME,
      version: 1,
      storage: createJSONStorage(() => syncStorage),
      merge: (persisted, current) => mergePersisted(persisted, current),
      partialize: ({ byMission, legacyOffBefore, liveClearPending, askedForAlways, stopNoticePending }) =>
        ({ byMission, legacyOffBefore, liveClearPending, askedForAlways, stopNoticePending }) as State,
    },
  ),
);

// First run: write the migrated state now so the stamped time is not recomputed on the next launch.
if (Storage.getItemSync(NAME) === null) useLocationSharing.setState({});
