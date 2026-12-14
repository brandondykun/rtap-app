import { create } from 'zustand';

import { myInvites, myRequests, waitingRequests, type ReceivedInvite, type JoinRequest } from '@/features/sharing/api';

import { useAccount } from './account';

type InvitesState = {
  /** Invitations waiting for the signed-in user. */
  invites: ReceivedInvite[];
  /** The user's own join requests: waiting or declined. */
  requests: JoinRequest[];
  /** How many join requests wait on each mission the user can approve on, by mission id (none: not listed). */
  waiting: Record<string, number>;
  /** Fetches the lists and the waiting counts (nothing, and no request, while signed out). A failed fetch keeps what was shown. */
  refresh: () => Promise<void>;
  /**
   * A waiting request whose mission is now on this phone was approved (the mission arrived through sync): it goes from
   * the list at once, and the lists are fetched again to match the server.
   */
  settleJoined: (missionIds: ReadonlySet<string>) => void;
};

const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);
const keepIfSame = <T>(next: T, shown: T): T => (same(next, shown) ? shown : next);
const byMission = (rows: readonly { mission_id: string; count: number }[]) => Object.fromEntries(rows.map((r) => [r.mission_id, r.count]));

/** The fetch in flight and the account it is for: another account never takes it over. */
let inFlight: { uid: string; promise: Promise<void> } | null = null;

export const useInvitesStore = create<InvitesState>((set, get) => ({
  invites: [],
  requests: [],
  waiting: {},
  refresh: () => {
    const uid = useAccount.getState().user?.id ?? null;
    if (uid === null) {
      set({ invites: [], requests: [], waiting: {} });
      return Promise.resolve();
    }
    if (inFlight?.uid === uid) return inFlight.promise;
    // Another account's lists are not this one's: nothing shows until its own answer is in.
    if (inFlight) set({ invites: [], requests: [], waiting: {} });
    const promise: Promise<void> = (async () => {
      try {
        const [invites, requests, waiting] = await Promise.all([myInvites(), myRequests(), waitingRequests()]);
        // Signed out or switched while the answer was out: it isn't this account's.
        if (useAccount.getState().user?.id !== uid) return;
        // An answer the same as what is shown keeps the list it has, so a timed refresh that changes nothing redraws nothing.
        set((s) => ({
          invites: invites.ok && !same(invites.value, s.invites) ? invites.value : s.invites,
          requests: requests.ok && !same(requests.value, s.requests) ? requests.value : s.requests,
          waiting: waiting.ok ? keepIfSame(byMission(waiting.value), s.waiting) : s.waiting,
        }));
      } finally {
        if (inFlight?.uid === uid) inFlight = null;
      }
    })();
    inFlight = { uid, promise };
    return promise;
  },
  settleJoined: (missionIds) => {
    const { requests } = get();
    const joined = requests.filter((r) => r.state === 'pending' && missionIds.has(r.mission_id));
    if (joined.length === 0) return;
    set({ requests: requests.filter((r) => !joined.includes(r)) });
    void get().refresh();
  },
}));
