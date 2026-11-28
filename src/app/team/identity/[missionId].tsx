import { useLocalSearchParams } from 'expo-router';

import { MissionIdentityScreen } from '@/features/sharing/MissionIdentityScreen';

export default function MissionIdentityRoute() {
  const { missionId } = useLocalSearchParams<{ missionId: string }>();
  return <MissionIdentityScreen missionId={missionId} />;
}
