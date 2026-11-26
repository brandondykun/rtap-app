import { create } from 'zustand';

import { myInvites, myRequests, type Invite, type JoinRequest } from '@/features/sharing/api';

import { useAccount } from './account';

type InvitesState = {
  /** Invitations waiting for the signed-in user. */
  invites: Invite[];
  /** The user's own join requests: waiting or declined. */
  requests: JoinRequest[];
  /** Fetches both lists (nothing, and no request, while signed out). A failed fetch keeps what was shown. */
  refresh: () => Promise<void>;
};

/** The fetch in flight and the account it is for: another account never takes it over. */
let inFlight: { uid: string; promise: Promise<void> } | null = null;

export const useInvitesStore = create<InvitesState>((set) => ({
  invites: [],
  requests: [],
  refresh: () => {
    const uid = useAccount.getState().user?.id ?? null;
    if (uid === null) {
      set({ invites: [], requests: [] });
      return Promise.resolve();
    }
    if (inFlight?.uid === uid) return inFlight.promise;
    // Another account's lists are not this one's: nothing shows until its own answer is in.
    if (inFlight) set({ invites: [], requests: [] });
    const promise: Promise<void> = (async () => {
      try {
        const [invites, requests] = await Promise.all([myInvites(), myRequests()]);
        // Signed out or switched while the answer was out: it isn't this account's.
        if (useAccount.getState().user?.id !== uid) return;
        set((s) => ({ invites: invites.ok ? invites.value : s.invites, requests: requests.ok ? requests.value : s.requests }));
      } finally {
        if (inFlight?.uid === uid) inFlight = null;
      }
    })();
    inFlight = { uid, promise };
    return promise;
  },
}));
