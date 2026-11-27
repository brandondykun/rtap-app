import { useLocalSearchParams } from 'expo-router';

import { MissionCodeScreen } from '@/features/sharing/MissionCodeScreen';

export default function MissionCodeRoute() {
  const { missionId } = useLocalSearchParams<{ missionId: string }>();
  return <MissionCodeScreen missionId={missionId} />;
}
