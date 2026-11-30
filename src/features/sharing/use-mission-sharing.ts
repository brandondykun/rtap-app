import { useCallback, useEffect } from 'react';
import { AppState } from 'react-native';

import { setMissionSharing, useMissionSharingStore } from '@/stores/mission-sharing';

import { missionSharing, type MissionSharing } from './api';
import { TEAM_REFRESH_MS } from './team-data';

export type MissionSharingState = {
  /** The server's last answer: running or why not, players and seats. Null until one arrives (or while offline). */
  status: MissionSharing | null;
  /** Ask again now. */
  refresh: () => Promise<void>;
  /** Show an answer Start or End returned. */
  set: (status: MissionSharing) => void;
};

/** Asks the server whether a mission is running and keeps the answer (a failed ask keeps the last one). */
export async function refreshMissionSharing(missionId: string): Promise<MissionSharing | null> {
  const r = await missionSharing(missionId);
  if (!r.ok) return null;
  setMissionSharing(missionId, r.value);
  return r.value;
}

/**
 * Whether a shared mission is running, from the server: asked on open, every `intervalMs` (Team's 15 s by default) and
 * when the app comes back to the foreground, while `enabled`. The answer is kept for everything else that reads it
 * (`useMissionRunning`).
 */
export function useMissionSharing(missionId: string, enabled: boolean, intervalMs = TEAM_REFRESH_MS): MissionSharingState {
  const status = useMissionSharingStore((s) => s.statuses[missionId] ?? null);
  const refresh = useCallback(async () => {
    await refreshMissionSharing(missionId);
  }, [missionId]);
  const set = useCallback((next: MissionSharing) => setMissionSharing(missionId, next), [missionId]);

  useEffect(() => {
    if (!enabled) return;
    void refresh();
    const timer = setInterval(() => void refresh(), intervalMs);
    const foreground = AppState.addEventListener('change', (state) => {
      if (state === 'active') void refresh();
    });
    return () => {
      clearInterval(timer);
      foreground.remove();
    };
  }, [enabled, intervalMs, refresh]);

  return { status, refresh, set };
}
