import { useCallback, useEffect, useRef, useState } from 'react';

import { missionSharing, type MissionSharing } from './api';

export type MissionSharingState = {
  /** The server's answer: running or why not, players and seats. Null until one arrives (or while offline). */
  status: MissionSharing | null;
  /** Show an answer Start or End returned. */
  set: (status: MissionSharing) => void;
  /** The latest ask has been answered, or failed (offline): there's nothing more to wait for. */
  settled: boolean;
  /** Asks again now (the server may not have caught up with a stop this device already sees). */
  again: () => void;
};

/**
 * A shared mission's details from the server, for its host's Sharing card: why it isn't running (ended, idle or the
 * plan lapsed) and the plan's seats. Asked once while `enabled`, and again whenever `askAgain` changes (the synced run
 * state, so a Start, End or stop arriving through sync brings fresh details). Never polled: whether it runs comes
 * through sync (`useMissionRunState`). A failed ask keeps the last answer.
 */
export function useMissionSharing(missionId: string, enabled: boolean, askAgain: unknown = null): MissionSharingState {
  const [status, setStatus] = useState<MissionSharing | null>(null);
  const [retries, setRetries] = useState(0);
  const again = useCallback(() => setRetries((n) => n + 1), []);
  // Which ask has been answered (or failed): settled while that's the current one. Asking again (`again`) keeps the
  // answer it has meanwhile: no spinner while the server catches up.
  const key = `${missionId}|${String(askAgain)}`;
  const [answeredKey, setAnsweredKey] = useState<string | null>(null);
  const settled = answeredKey === key;
  // Bumped when what to ask changes: an older answer then has nothing to say.
  const generation = useRef(0);
  const set = useCallback((next: MissionSharing) => {
    generation.current += 1;
    setStatus(next);
    setAnsweredKey(key);
  }, [key]);

  useEffect(() => {
    if (!enabled) return;
    const gen = ++generation.current;
    void missionSharing(missionId)
      .then((r) => {
        if (gen !== generation.current) return;
        if (r.ok) setStatus(r.value);
        setAnsweredKey(key);
      })
      .catch(() => {
        if (gen === generation.current) setAnsweredKey(key);
      });
  }, [missionId, enabled, askAgain, key, retries]);

  return { status, set, settled, again };
}
