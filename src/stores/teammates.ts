import { create } from 'zustand';

import type { ServerMember } from '@/features/live/protocol';

/** A teammate's live position. `seenAtMs` is on this phone's clock: when the server received the fix. */
export type Teammate = {
  publicId: string;
  lat: number;
  lon: number;
  heading: number | null;
  accuracy: number;
  seenAtMs: number;
  source: 'live' | 'background';
};

type TeammatesValues = {
  byPublicId: Record<string, Teammate>;
  /** The mission these positions belong to; set by a snapshot. */
  missionId: string | null;
};

type TeammatesActions = {
  /** A snapshot: everyone in `members`, nobody else, for `missionId`. */
  replace: (missionId: string, members: ServerMember[], nowMs: number) => void;
  /** One person's new position; ignored unless `missionId` is the store's. */
  upsert: (missionId: string, member: ServerMember, nowMs: number) => void;
  remove: (publicId: string) => void;
  clear: () => void;
};

export const INITIAL_TEAMMATES: TeammatesValues = { byPublicId: {}, missionId: null };

function teammateOf(member: ServerMember, nowMs: number): Teammate {
  const { publicId, lat, lon, heading, accuracy, ageMs, source } = member;
  // ageMs, not a server timestamp, so the two phones' clocks never need to agree.
  return { publicId, lat, lon, heading, accuracy, seenAtMs: nowMs - ageMs, source };
}

/** Teammates' live positions in the open mission. In memory only: never stored on the phone. */
export const useTeammates = create<TeammatesValues & TeammatesActions>()((set) => ({
  ...INITIAL_TEAMMATES,
  replace: (missionId, members, nowMs) =>
    set({ missionId, byPublicId: Object.fromEntries(members.map((m) => [m.publicId, teammateOf(m, nowMs)])) }),
  upsert: (missionId, member, nowMs) =>
    set((state) =>
      state.missionId === missionId
        ? { byPublicId: { ...state.byPublicId, [member.publicId]: teammateOf(member, nowMs) } }
        : state,
    ),
  remove: (publicId) =>
    set((state) => {
      if (!(publicId in state.byPublicId)) return state;
      const { [publicId]: _removed, ...rest } = state.byPublicId;
      return { byPublicId: rest };
    }),
  clear: () => set(INITIAL_TEAMMATES),
}));
