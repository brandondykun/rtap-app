import { useEffect, useRef } from 'react';
import { map } from 'rxjs';

import { useObservable } from '@/hooks/use-observable';
import { useCommandContext } from '@/lib/db/command-context-provider';
import { Tables } from '@/lib/db/schema';
import { useInvitesStore } from '@/stores/invites';

/** Writes are heard by the table that stores them: the synced one. */
const INBOX_TABLE = `synced_${Tables.inbox}`;

/**
 * The signed-in user's inbox stamp: when their invites or join requests (or, for an approver, a mission's pending ones)
 * last changed on the server, as sync brings it. Null while none has synced; undefined until read.
 */
export function useInboxStamp(): string | null | undefined {
  const { db } = useCommandContext();
  return useObservable(
    () => db.watch<{ changed_at: string | null }>(`SELECT changed_at FROM ${Tables.inbox} LIMIT 1`, [], [INBOX_TABLE]).pipe(map((rows) => rows[0]?.changed_at ?? null)),
    undefined,
    [db],
  );
}

/**
 * Calls `onChange` each time the stamp moves. The stamp first read from the device is no news (it was already there),
 * nor is a new database's first read; any change after that is, the first stamp to arrive included.
 */
export function useOnInboxChange(onChange: () => void): string | null | undefined {
  const stamp = useInboxStamp();
  const seen = useRef<string | null | undefined>(undefined);
  const latest = useRef(onChange);
  useEffect(() => {
    latest.current = onChange;
  });
  useEffect(() => {
    if (stamp === undefined) return;
    const before = seen.current;
    seen.current = stamp;
    if (before !== undefined && before !== stamp) latest.current();
  }, [stamp]);
  return stamp;
}

/**
 * Fetches the user's invites and requests again whenever the stamp moves, wherever they are in the app (the Missions
 * badge too). Mounted once, inside the database's provider; the launch, foreground and account-change fetches are
 * `useInvitesRefresh`'s. Gives the stamp (undefined until first read).
 */
export function useInvitesFollowInbox(): string | null | undefined {
  return useOnInboxChange(() => void useInvitesStore.getState().refresh());
}
