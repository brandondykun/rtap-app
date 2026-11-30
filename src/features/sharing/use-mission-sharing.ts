import { useCallback, useEffect, useRef, useState } from 'react';

import { missionSharing, type MissionSharing } from './api';
import { TEAM_REFRESH_MS } from './team-data';

export type MissionSharingState = {
  /** The server's last answer: running or why not, players and seats. Null until one arrives (or while offline). */
  status: MissionSharing | null;
  /** Ask again now (after Start or End answered, it's set from their answer instead). */
  refresh: () => Promise<void>;
  /** Show an answer Start or End returned. */
  set: (status: MissionSharing) => void;
};

/**
 * Whether a shared mission is running, from the server: asked on open and every 15 s while `enabled` (Team is open on
 * a shared mission), like Team's requests and invites. A failed ask keeps the last answer.
 */
export function useMissionSharing(missionId: string, enabled: boolean): MissionSharingState {
  const [status, setStatus] = useState<MissionSharing | null>(null);
  // Bumped when the mission changes or the hook stops: an older answer has nothing to say then.
  const generation = useRef(0);
  const last = useRef('null');

  const take = useCallback((next: MissionSharing) => {
    const seen = JSON.stringify(next);
    if (seen === last.current) return;
    last.current = seen;
    setStatus(next);
  }, []);

  const refresh = useCallback(async () => {
    const gen = generation.current;
    const r = await missionSharing(missionId);
    if (gen === generation.current && r.ok) take(r.value);
  }, [missionId, take]);

  useEffect(() => {
    generation.current += 1;
    if (!enabled) return;
    void refresh();
    const timer = setInterval(() => void refresh(), TEAM_REFRESH_MS);
    return () => {
      generation.current += 1;
      clearInterval(timer);
    };
  }, [enabled, refresh]);

  return { status, refresh, set: take };
}
