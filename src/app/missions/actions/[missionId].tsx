import { useLocalSearchParams } from 'expo-router';

import { MissionActionsSheet } from '@/features/missions/MissionActionsSheet';

export default function MissionActionsRoute() {
  const { missionId, name } = useLocalSearchParams<{ missionId: string; name?: string }>();
  return <MissionActionsSheet missionId={missionId} name={name} />;
}
