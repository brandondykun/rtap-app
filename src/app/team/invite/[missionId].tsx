import { useLocalSearchParams } from 'expo-router';

import { InviteByIdScreen } from '@/features/sharing/InviteByIdScreen';

export default function InviteByIdRoute() {
  const { missionId } = useLocalSearchParams<{ missionId: string }>();
  return <InviteByIdScreen missionId={missionId} />;
}
