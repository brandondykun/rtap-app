import { router } from 'expo-router';

/** What the scanner is opened for: a person's code (to invite them to `missionId`) or a mission's code (to ask to join). */
export type ScanWant = 'person' | 'mission';

/** Opens the in-app scanner over the current screen. A person's code needs the mission to invite them to. */
export function openScanner(want: ScanWant, missionId?: string): void {
  router.push({ pathname: '/scan', params: missionId ? { want, missionId } : { want } });
}
