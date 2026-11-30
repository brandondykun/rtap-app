import { useCallback, useEffect, useRef, useState } from 'react';

import { missionSharing, type MissionSharing } from './api';

export type MissionSharingState = {
  /** The server's answer: running or why not, players and seats. Null until one arrives (or while offline). */
  status: MissionSharing | null;
  /** Show an answer Start or End returned. */
  set: (status: MissionSharing) => void;
};

/**
 * A shared mission's details from the server, for its host's Sharing card: why it isn't running (ended, idle or the
 * plan lapsed) and the plan's seats. Asked once while `enabled`, and again whenever `askAgain` changes (the synced run
 * state, so a Start, End or stop arriving through sync brings fresh details). Never polled: whether it runs comes
 * through sync (`useMissionRunState`). A failed ask keeps the last answer.
 */
export function useMissionSharing(missionId: string, enabled: boolean, askAgain: unknown = null): MissionSharingState {
  const [status, setStatus] = useState<MissionSharing | null>(null);
  // Bumped when what to ask changes: an older answer then has nothing to say.
  const generation = useRef(0);
  const set = useCallback((next: MissionSharing) => {
    generation.current += 1;
    setStatus(next);
  }, []);

  useEffect(() => {
    if (!enabled) return;
    const gen = ++generation.current;
    void missionSharing(missionId).then((r) => {
      if (r.ok && gen === generation.current) setStatus(r.value);
    });
  }, [missionId, enabled, askAgain]);

  return { status, set };
}
