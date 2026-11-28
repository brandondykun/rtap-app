import { useEffect, useState } from 'react';

import { activeSubscription } from '@/features/account/subscription';
import { useRememberedObservable } from '@/hooks/use-observable';
import { useCommandContext } from '@/lib/db/command-context-provider';
import { useAccount } from '@/stores/account';

import { isViewOnly, observeMissionAccess, type MissionAccess, type MissionRole } from './roles';

export type MissionAccessState = { role: MissionRole; viewOnly: boolean; canInvite: boolean };

const LOCAL: MissionAccess = { role: 'local', canInvite: false, members: [] };

/** Longest timer setTimeout keeps (about 24 days); a later end is checked again when it fires. */
const MAX_TIMER_MS = 2 ** 31 - 1;

/**
 * Whether the signed-in account has no active subscription in the last known `/me`. Turns true by itself when a running
 * subscription reaches its end while the screen is open.
 */
export function useLapsed(): boolean {
  const user = useAccount((s) => s.user);
  const [now, setNow] = useState(Date.now);
  const expiresAt = activeSubscription(user, now)?.expires_at ?? null;
  useEffect(() => {
    if (expiresAt === null) return;
    const timer = setTimeout(() => setNow(Date.now()), Math.min(MAX_TIMER_MS, Math.max(0, Date.parse(expiresAt) - Date.now()) + 1));
    return () => clearTimeout(timer);
  }, [expiresAt, now]);
  // A `now` older than a newly known subscription's end reads it as running: its timer fires at once and corrects it.
  return activeSubscription(user, now) === null;
}

/**
 * The user's place in a mission and what it lets them do: `viewOnly` while they're a member (not the owner) and their
 * subscription has ended, so every edit entry point is off; `canInvite` as in `observeMissionAccess`. Live: follows sync
 * and the account. Until the members are read it's `local` (editable).
 */
export function useMissionAccess(missionId: string): MissionAccessState {
  const ctx = useCommandContext();
  const myPublicId = useAccount((s) => s.user?.public_id ?? null);
  const access = useRememberedObservable(ctx.db, `mission-access:${missionId}:${myPublicId ?? ''}`, () => observeMissionAccess(ctx.db, missionId, myPublicId), LOCAL, [
    ctx,
    missionId,
    myPublicId,
  ]);
  const lapsed = useLapsed();
  return { role: access.role, viewOnly: isViewOnly(access.role, lapsed), canInvite: access.canInvite };
}
