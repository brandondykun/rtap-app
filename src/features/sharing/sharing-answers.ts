import { create } from 'zustand';

import type { MissionSharing } from './api';

/**
 * The server's latest answer to Start or Use an Op Pass made on a sheet over Team: Team's Sharing card shows it at once
 * (seats, running) instead of waiting for sync, as it does for its own Start and End. `id` tells repeats apart.
 */
type Answer = { id: number; missionId: string; status: MissionSharing };

let nextId = 1;

export const useSharingAnswers = create<{ answer: Answer | null; publish: (missionId: string, status: MissionSharing) => void }>()((set) => ({
  answer: null,
  publish: (missionId, status) => set({ answer: { id: nextId++, missionId, status } }),
}));
