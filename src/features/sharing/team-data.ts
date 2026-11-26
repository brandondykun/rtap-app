import { useCallback, useEffect, useRef, useState } from 'react';
import { map, type Observable } from 'rxjs';

import type { AppDb } from '@/lib/db/app-db';
import { Tables } from '@/lib/db/schema';

import { getJoinCode, listJoinRequests, listMissionInvites, type Invite, type MissionJoinRequest, type SharingError, type SharingResult } from './api';
import { teamLoadFailed } from './messages';

/** How often the Team screen asks again for requests and pending invites while it is open. */
export const TEAM_REFRESH_MS = 15_000;

/** The mission as the Team screen names it, and its "Members can invite" switch (off in a file that doesn't sync). */
export type TeamMission = { name: string; membersCanInvite: boolean };

export function observeTeamMission(db: AppDb, missionId: string): Observable<TeamMission | null> {
  return db
    .watch<{ name: string; members_can_invite: number | null }>(`SELECT name, members_can_invite FROM ${Tables.missions} WHERE id = ?`, [missionId], [Tables.missions])
    .pipe(map((rows) => (rows[0] ? { name: rows[0].name, membersCanInvite: rows[0].members_can_invite === 1 } : null)));
}

/** What the server holds for the Team screen: the join code (any member), and for approvers the requests and invites. */
export type TeamLists = {
  code: string | null;
  requests: MissionJoinRequest[];
  invites: Invite[];
  /** What the last fetch couldn't load, why, and what to do (a fix-it line), or null. */
  error: string | null;
  /** The join code's fetch failed and no code is shown: say so instead of loading forever. */
  codeFailed: boolean;
  refreshing: boolean;
  /** Asks again now (pull-to-refresh, or after an action). */
  refresh: () => Promise<void>;
  /** An approver's lists are being fetched again by `reload`: the screen shows it where the invites are. */
  updating: boolean;
  /** Asks again now without pull-to-refresh's spinner (back from the scanner, or after a typed invite), setting `updating`. */
  reload: () => Promise<void>;
  /** Shows a new join code at once (after Reset). */
  setCode: (code: string) => void;
};

/**
 * Fetches the join code when `member` turns true, and the requests and pending invites when `approver` does, then asks
 * again every TEAM_REFRESH_MS while mounted (the code too, until one is shown). A list the user may no longer see is
 * dropped, so a switch turned off hides it at once. An answer that arrives after its mission or permission changed is
 * ignored. A failure says what couldn't load, why and what to do (`error`; `codeFailed` when no code is shown).
 */
export function useTeamLists(missionId: string, member: boolean, approver: boolean): TeamLists {
  const [code, setCode] = useState<string | null>(null);
  const [requests, setRequests] = useState<MissionJoinRequest[]>([]);
  const [invites, setInvites] = useState<Invite[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [codeFailed, setCodeFailed] = useState(false);
  const [refreshing, setRefreshing] = useState(false);
  // Whether a code is shown: the timed refresh asks for it again until one is.
  const hasCode = useRef(false);
  // Bumped whenever what to fetch changes: an older answer then has nothing to say.
  const generation = useRef(0);

  const fetchLists = useCallback(
    async (withCode: boolean) => {
      const gen = generation.current;
      const failed: { code: SharingError | null; lists: SharingError | null } = { code: null, lists: null };
      const take = <T>(r: SharingResult<T>, set: (v: T) => void, failed: (e: SharingError) => void) => {
        if (gen !== generation.current) return;
        if (r.ok) set(r.value);
        else failed(r.error);
      };
      const askCode = (withCode || !hasCode.current) && member;
      const setCodeShown = (value: string) => {
        hasCode.current = true;
        setCode(value);
      };
      await Promise.all([
        askCode ? getJoinCode(missionId).then((r) => take(r, setCodeShown, (e) => (failed.code = e))) : null,
        approver ? listJoinRequests(missionId).then((r) => take(r, setRequests, (e) => (failed.lists ??= e))) : null,
        approver ? listMissionInvites(missionId).then((r) => take(r, setInvites, (e) => (failed.lists ??= e))) : null,
      ]);
      if (gen !== generation.current) return;
      // A code already shown stays usable when asking again fails: only a missing one is a failure to show.
      const codeError = hasCode.current ? null : failed.code;
      if (askCode) setCodeFailed(codeError !== null);
      const first = codeError ?? failed.lists;
      setError(first ? teamLoadFailed(codeError !== null, failed.lists !== null, first) : null);
    },
    [missionId, member, approver],
  );

  useEffect(() => {
    generation.current += 1;
    if (!member && !approver) return;
    void fetchLists(true);
    const timer = setInterval(() => void fetchLists(false), TEAM_REFRESH_MS);
    return () => {
      clearInterval(timer);
      generation.current += 1;
    };
  }, [fetchLists, member, approver]);

  const refresh = useCallback(async () => {
    setRefreshing(true);
    await fetchLists(true);
    setRefreshing(false);
  }, [fetchLists]);

  const [updating, setUpdating] = useState(false);
  const reload = useCallback(async () => {
    setUpdating(true);
    await fetchLists(true);
    setUpdating(false);
  }, [fetchLists]);

  const showCode = useCallback((value: string) => {
    hasCode.current = true;
    setCode(value);
    setCodeFailed(false);
  }, []);
  // What the user may no longer see is dropped at once (the switch turned off), not at the next fetch.
  return {
    code: member ? code : null,
    requests: approver ? requests : [],
    invites: approver ? invites : [],
    error,
    codeFailed: member && codeFailed && code === null,
    refreshing,
    refresh,
    updating: approver && updating,
    reload,
    setCode: showCode,
  };
}
