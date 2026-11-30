import { create } from 'zustand';

import type { components } from '@/lib/api/schema';

type MissionSharing = components['schemas']['MissionSharing'];

/**
 * The last answer the server gave about each shared mission: running or why not, its players and seats. Filled by Team,
 * the map and Missions as they ask; empty for a mission not asked about yet (treated as running until known: the server
 * refuses anything it wouldn't take). Not saved: it starts empty each launch.
 */
export const useMissionSharingStore = create<{ statuses: Readonly<Record<string, MissionSharing>> }>(() => ({ statuses: {} }));

/** Keeps the server's latest answer for a mission (the same answer changes nothing). */
export function setMissionSharing(missionId: string, status: MissionSharing): void {
  const { statuses } = useMissionSharingStore.getState();
  if (JSON.stringify(statuses[missionId]) === JSON.stringify(status)) return;
  useMissionSharingStore.setState({ statuses: { ...statuses, [missionId]: status } });
}

/** Whether a mission is running as last known: null when not asked about yet. */
export function useMissionRunning(missionId: string): boolean | null {
  return useMissionSharingStore((s) => s.statuses[missionId]?.running ?? null);
}
