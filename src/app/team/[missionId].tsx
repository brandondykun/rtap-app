import { useLocalSearchParams } from 'expo-router';

import { useCloseMenuOnceShown } from '@/features/menus/use-close-menu-once-shown';
import { TeamScreen } from '@/features/sharing/TeamScreen';

export default function TeamRoute() {
  useCloseMenuOnceShown();
  const { missionId } = useLocalSearchParams<{ missionId: string }>();
  return <TeamScreen missionId={missionId} />;
}
