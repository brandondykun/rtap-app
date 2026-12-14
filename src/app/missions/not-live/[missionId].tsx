import { useLocalSearchParams } from 'expo-router';

import { NotLiveSheet } from '@/features/missions/NotLiveSheet';

/** A member's shared mission that isn't live, tapped on Missions: Open (view only) or Make a copy. */
export default function NotLiveRoute() {
  const { missionId, name } = useLocalSearchParams<{ missionId: string; name?: string }>();
  return <NotLiveSheet missionId={missionId} name={name || 'This mission'} />;
}
