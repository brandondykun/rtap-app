import { useLocalSearchParams } from 'expo-router';

import { TeamScreen } from '@/features/sharing/TeamScreen';

export default function TeamRoute() {
  const { missionId } = useLocalSearchParams<{ missionId: string }>();
  return <TeamScreen missionId={missionId} />;
}
