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
  sharingOn: (missionId: string, missionCreatedAtMs: number) => boolean;
  setMissionSharing: (missionId: string, on: boolean, knownStop: string | null) => void;
  /** Returns true when this stop turned sharing off (the caller shows the notice). */
  noteStop: (missionId: string, stoppedAt: string, missionCreatedAtMs: number) => boolean;
};

const NAME = 'location-sharing';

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
  return {
    ...current,
    byMission,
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
      sharingOn: (missionId, missionCreatedAtMs) => {
        const entry = get().byMission[missionId];
        if (entry) return entry.on;
        const { legacyOffBefore } = get();
        return !(legacyOffBefore !== null && missionCreatedAtMs < legacyOffBefore);
      },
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
      noteStop: (missionId, stoppedAt, missionCreatedAtMs) => {
        const stopMs = parseServerTime(stoppedAt);
        if (stopMs === null) return false;
        const entry = get().byMission[missionId];
        const lastStop = latest(stoppedAt, entry?.lastStop ?? null);
        const ackMs = parseServerTime(entry?.ackStop);
        const isNew = ackMs === null || stopMs > ackMs;
        const wasOn = get().sharingOn(missionId, missionCreatedAtMs);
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
      partialize: ({ byMission, legacyOffBefore }) => ({ byMission, legacyOffBefore }) as State,
    },
  ),
);

// First run: write the migrated state now so the stamped time is not recomputed on the next launch.
if (Storage.getItemSync(NAME) === null) useLocationSharing.setState({});
