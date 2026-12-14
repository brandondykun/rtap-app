import { useEffect } from 'react';
import { AppState } from 'react-native';

import { useAccount } from '@/stores/account';
import { useInvitesStore } from '@/stores/invites';

/** The invitations and join requests waiting for the signed-in user, and a way to fetch them again. Empty while signed out. */
export function useInvites() {
  const invites = useInvitesStore((s) => s.invites);
  const requests = useInvitesStore((s) => s.requests);
  const refresh = useInvitesStore((s) => s.refresh);
  return { invites, requests, refresh };
}

/** How many invitations wait (the badge on the Missions entry). */
export function useInviteCount(): number {
  return useInvitesStore((s) => s.invites.length);
}

/** How many join requests wait on `missionId` for the user to answer (0 when none, or they can't approve there). */
export function useWaitingCount(missionId: string | null): number {
  return useInvitesStore((s) => (missionId === null ? 0 : (s.waiting[missionId] ?? 0)));
}

/** Fetches the lists on launch, whenever the app comes to the foreground and when the signed-in account changes. Mounted once at the root. */
export function useInvitesRefresh(): void {
  const userId = useAccount((s) => s.user?.id ?? null);
  useEffect(() => {
    const refresh = () => void useInvitesStore.getState().refresh();
    refresh();
    const sub = AppState.addEventListener('change', (state) => {
      if (state === 'active') refresh();
    });
    return () => sub.remove();
  }, [userId]);
}
