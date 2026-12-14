import { useLocalSearchParams } from 'expo-router';

import { MissionGoneSheet } from '@/features/sharing/MissionGoneSheet';

/** Over the map of a mission that has gone (removed or deleted): why, and Go to Missions or Open my copy. */
export default function MissionGoneRoute() {
  const { missionId, reason, name, copyId } = useLocalSearchParams<{ missionId: string; reason?: string; name?: string; copyId?: string }>();
  return <MissionGoneSheet missionId={missionId} reason={reason ?? ''} name={name ?? ''} copyId={copyId || null} />;
}
