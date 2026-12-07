import { useLocalSearchParams } from 'expo-router';

import { CreateMissionScreen } from '@/features/missions/CreateMissionScreen';

export default function NewMissionRoute() {
  // stay: made from the empty Missions screen, it stays on Missions, where the share box shows the next step.
  const { stay } = useLocalSearchParams<{ stay?: string }>();
  return <CreateMissionScreen stay={stay === '1'} />;
}
