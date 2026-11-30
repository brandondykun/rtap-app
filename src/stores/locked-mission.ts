import { create } from 'zustand';

type LockedMissionState = {
  /** The shared mission whose locked popup Missions shows; null when none is up. */
  missionId: string | null;
  show: (missionId: string) => void;
  clear: () => void;
};

/**
 * Which locked mission (a member's shared mission that isn't running) Missions asks about, Open or Make a copy: set
 * by a tap on its card.
 */
export const useLockedMission = create<LockedMissionState>()((set) => ({
  missionId: null,
  show: (missionId) => set({ missionId }),
  clear: () => set({ missionId: null }),
}));
