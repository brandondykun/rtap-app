import { useLocalSearchParams } from 'expo-router';

import { MissionActionsSheet } from '@/features/missions/MissionActionsSheet';

export default function MissionActionsRoute() {
  const { missionId } = useLocalSearchParams<{ missionId: string }>();
  return <MissionActionsSheet missionId={missionId} />;
}
