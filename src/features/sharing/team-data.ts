import { useCallback, useEffect, useRef, useState } from 'react';
import { map, type Observable } from 'rxjs';

import type { AppDb } from '@/lib/db/app-db';
import { Tables } from '@/lib/db/schema';

import { listJoinRequests, listMissionInvites, type Invite, type MissionJoinRequest, type SharingError, type SharingResult } from './api';
import { useOnInboxChange } from './inbox';
import { teamLoadFailed } from './messages';

/**
 * The mission as the Team screen names it, and its "Members can add people" switch (off in a file that doesn't sync).
 *
 * - `joinCode`: what the mission's QR shows; null until it has synced to this device.
 * - `syncOnly`: on the server only to sync across its owner's devices (never shared).
 * - `uncoveredSince`: when the server found nothing paying for it (ISO), null while covered: it comes off the server 30
 *   days after.
 */
export type TeamMission = { name: string; membersCanInvite: boolean; joinCode: string | null; syncOnly: boolean; uncoveredSince: string | null };

type MissionRow = { name: string; members_can_invite: number | null; join_code: string | null; sync_only: number | null; uncovered_since: string | null };

export function observeTeamMission(db: AppDb, missionId: string): Observable<TeamMission | null> {
  return db
    .watch<MissionRow>(`SELECT name, members_can_invite, join_code, sync_only, uncovered_since FROM ${Tables.missions} WHERE id = ?`, [missionId], [Tables.missions])
    .pipe(
      map((rows) => {
        const r = rows[0];
        if (!r) return null;
        return { name: r.name, membersCanInvite: r.members_can_invite === 1, joinCode: r.join_code || null, syncOnly: r.sync_only === 1, uncoveredSince: r.uncovered_since || null };
      }),
    );
}

/** What the server holds for the Team screen: for approvers, the join requests and pending invites. */
export type TeamLists = {
  requests: MissionJoinRequest[];
  invites: Invite[];
  /** What the last fetch couldn't load, why, and what to do (a fix-it line), or null. */
  error: string | null;
  refreshing: boolean;
  /** Whether the invites' first fetch has answered (or failed): until then, no invites means not read yet, not none. */
  invitesLoaded: boolean;
  /** Asks again now (pull-to-refresh, or after an action). */
  refresh: () => Promise<void>;
  /** An approver's lists are being fetched again by `reload`: the screen shows it where the invites are. */
  updating: boolean;
  /** Asks again now without pull-to-refresh's spinner (back from the scanner or Invite by ID), setting `updating`. */
  reload: () => Promise<void>;
};

/**
 * Fetches the requests and pending invites while `approver` is true, then again whenever the user's inbox stamp moves
 * (the server's word, through sync, that they changed: `inbox.ts`). Lists the user may no longer see are dropped, so a switch turned off hides them at once. An answer that
 * arrives after its mission or permission changed is ignored. A failure says what couldn't load, why and what to do
 * (`error`). The mission code has its own sheet, which fetches it (MissionCodeScreen).
 */
export function useTeamLists(missionId: string, approver: boolean): TeamLists {
  const [requests, setRequests] = useState<MissionJoinRequest[]>([]);
  const [invites, setInvites] = useState<Invite[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [refreshing, setRefreshing] = useState(false);
  const [invitesLoaded, setInvitesLoaded] = useState(false);
  // Bumped whenever what to fetch changes: an older answer then has nothing to say.
  const generation = useRef(0);
  // What the lists last held, as fetched (they start empty).
  const lastRequests = useRef('[]');
  const lastInvites = useRef('[]');
  const lastError = useRef<string | null>(null);
  const invitesRead = useRef(false);

  const fetchLists = useCallback(async () => {
    const gen = generation.current;
    let failed: SharingError | null = null;
    // The same answer as last time sets nothing, so a timed refresh that changes nothing redraws nothing.
    const take = <T>(r: SharingResult<T>, last: { current: string }, set: (v: T) => void) => {
      if (gen !== generation.current) return;
      if (!r.ok) {
        failed ??= r.error;
        return;
      }
      const seen = JSON.stringify(r.value);
      if (seen === last.current) return;
      last.current = seen;
      set(r.value);
    };
    await Promise.all([
      listJoinRequests(missionId).then((r) => take(r, lastRequests, setRequests)),
      listMissionInvites(missionId).then((r) => {
        take(r, lastInvites, setInvites);
        // Together with the invites, so they draw at once.
        if (gen !== generation.current || invitesRead.current) return;
        invitesRead.current = true;
        setInvitesLoaded(true);
      }),
    ]);
    if (gen !== generation.current) return;
    const message = failed ? teamLoadFailed(failed) : null;
    if (message !== lastError.current) {
      lastError.current = message;
      setError(message);
    }
  }, [missionId]);

  useEffect(() => {
    generation.current += 1;
    if (!approver) return;
    void fetchLists();
    return () => {
      generation.current += 1;
    };
  }, [fetchLists, approver]);
  useOnInboxChange(() => {
    if (approver) void fetchLists();
  });

  const refresh = useCallback(async () => {
    if (!approver) return;
    setRefreshing(true);
    await fetchLists();
    setRefreshing(false);
  }, [fetchLists, approver]);

  const [updating, setUpdating] = useState(false);
  const reload = useCallback(async () => {
    if (!approver) return;
    setUpdating(true);
    await fetchLists();
    setUpdating(false);
  }, [fetchLists, approver]);

  // What the user may no longer see is dropped at once (the switch turned off), not at the next fetch.
  return {
    requests: approver ? requests : [],
    invites: approver ? invites : [],
    error: approver ? error : null,
    refreshing,
    invitesLoaded,
    refresh,
    updating: approver && updating,
    reload,
  };
}
