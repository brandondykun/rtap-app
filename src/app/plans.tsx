import { useLocalSearchParams } from 'expo-router';

import { PlansScreen } from '@/features/purchases/PlansScreen';

/** `start`: opened to start sharing this mission; buying goes back and starts it. */
export default function PlansRoute() {
  const { start } = useLocalSearchParams<{ start?: string }>();
  return <PlansScreen startMissionId={start ?? null} />;
}
