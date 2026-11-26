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

let inFlight: Promise<void> | null = null;

export const useInvitesStore = create<InvitesState>((set) => ({
  invites: [],
  requests: [],
  refresh: () => {
    if (!useAccount.getState().user) {
      set({ invites: [], requests: [] });
      return Promise.resolve();
    }
    if (inFlight) return inFlight;
    inFlight = (async () => {
      try {
        const [invites, requests] = await Promise.all([myInvites(), myRequests()]);
        // Signed out (or switched) while the answer was out: it isn't this account's.
        if (!useAccount.getState().user) return;
        set((s) => ({ invites: invites.ok ? invites.value : s.invites, requests: requests.ok ? requests.value : s.requests }));
      } finally {
        inFlight = null;
      }
    })();
    return inFlight;
  },
}));
