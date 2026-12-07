import { useLocalSearchParams } from 'expo-router';

import { PlanNeededSheet } from '@/features/sharing/PlanNeededSheet';

/** Start sharing with nothing to share with, over Team or Missions: the mission's `name` as shown there. */
export default function PlanNeededRoute() {
  const { missionId, name } = useLocalSearchParams<{ missionId: string; name?: string }>();
  return <PlanNeededSheet missionId={missionId} name={name || 'this mission'} />;
}
