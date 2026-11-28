import { create } from 'zustand';

type LockedMissionState = {
  /** The shared mission whose locked popup Missions shows; null when none is up. */
  missionId: string | null;
  show: (missionId: string) => void;
  clear: () => void;
};

/**
 * Which locked mission (a member's shared mission after their subscription ended) Missions asks about: set by a tap on
 * its card, or by the map when the subscription ends while it's open and it goes back to Missions.
 */
export const useLockedMission = create<LockedMissionState>()((set) => ({
  missionId: null,
  show: (missionId) => set({ missionId }),
  clear: () => set({ missionId: null }),
}));
