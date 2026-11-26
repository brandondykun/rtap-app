import { useCallback, useEffect, useRef, useState } from 'react';
import { map, type Observable } from 'rxjs';

import type { AppDb } from '@/lib/db/app-db';
import { Tables } from '@/lib/db/schema';

import { getJoinCode, listJoinRequests, listMissionInvites, sharingMessage, type Invite, type MissionJoinRequest, type SharingResult } from './api';

/** How often the Team menu asks again for requests and pending invites while it is open. */
export const TEAM_REFRESH_MS = 15_000;

/** The mission as the Team menu names it, and its "Members can invite" switch (off in a file that doesn't sync). */
export type TeamMission = { name: string; membersCanInvite: boolean };

export function observeTeamMission(db: AppDb, missionId: string): Observable<TeamMission | null> {
  return db
    .watch<{ name: string; members_can_invite: number | null }>(`SELECT name, members_can_invite FROM ${Tables.missions} WHERE id = ?`, [missionId], [Tables.missions])
    .pipe(map((rows) => (rows[0] ? { name: rows[0].name, membersCanInvite: rows[0].members_can_invite === 1 } : null)));
}

/** What the server holds for the Team menu: the join code (any member), and for approvers the requests and invites. */
export type TeamLists = {
  code: string | null;
  requests: MissionJoinRequest[];
  invites: Invite[];
  /** Why the last fetch failed (a fix-it line), or null. */
  error: string | null;
  refreshing: boolean;
  /** Asks again now (pull-to-refresh, or after an action). */
  refresh: () => Promise<void>;
  /** Shows a new join code at once (after Reset). */
  setCode: (code: string) => void;
};

/**
 * Fetches the join code when `member` turns true, and the requests and pending invites when `approver` does, then asks
 * again every TEAM_REFRESH_MS while mounted. A list the user may no longer see is dropped, so a switch turned off hides
 * it at once. An answer that arrives after its mission or permission changed is ignored.
 */
export function useTeamLists(missionId: string, member: boolean, approver: boolean): TeamLists {
  const [code, setCode] = useState<string | null>(null);
  const [requests, setRequests] = useState<MissionJoinRequest[]>([]);
  const [invites, setInvites] = useState<Invite[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [refreshing, setRefreshing] = useState(false);
  // Bumped whenever what to fetch changes: an older answer then has nothing to say.
  const generation = useRef(0);

  const fetchLists = useCallback(
    async (withCode: boolean) => {
      const gen = generation.current;
      const failures: string[] = [];
      const take = <T>(r: SharingResult<T>, set: (v: T) => void) => {
        if (gen !== generation.current) return;
        if (r.ok) set(r.value);
        else failures.push(sharingMessage(r.error));
      };
      await Promise.all([
        withCode && member ? getJoinCode(missionId).then((r) => take(r, setCode)) : null,
        approver ? listJoinRequests(missionId).then((r) => take(r, setRequests)) : null,
        approver ? listMissionInvites(missionId).then((r) => take(r, setInvites)) : null,
      ]);
      if (gen === generation.current) setError(failures[0] ?? null);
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

  // What the user may no longer see is dropped at once (the switch turned off), not at the next fetch.
  return { code: member ? code : null, requests: approver ? requests : [], invites: approver ? invites : [], error, refreshing, refresh, setCode };
}
