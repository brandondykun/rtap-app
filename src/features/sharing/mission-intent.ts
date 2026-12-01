import { create } from 'zustand';

/**
 * Something asked of a mission on a screen over the one that does it: a mission's ⋯ sheet (Start sharing, Stop sharing,
 * Delete, Leave, done by Missions with its own confirms), or Plans after a purchase made to start sharing (done by the
 * screen Plans was opened from, Missions or Team). The screen on top again takes it (`take`), so it's done once.
 */
export type IntentAction = 'start' | 'stop' | 'delete' | 'leave';
export type MissionIntent = { id: number; missionId: string; action: IntentAction };

let nextId = 1;

export const useMissionIntent = create<{
  intent: MissionIntent | null;
  ask: (missionId: string, action: IntentAction) => void;
  /** Clears it if it's still `id`; whether it was. */
  take: (id: number) => boolean;
}>()((set, get) => ({
  intent: null,
  ask: (missionId, action) => set({ intent: { id: nextId++, missionId, action } }),
  take: (id) => {
    if (get().intent?.id !== id) return false;
    set({ intent: null });
    return true;
  },
}));
