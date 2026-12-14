import { useLocalSearchParams } from 'expo-router';

import { CancelRequestSheet } from '@/features/sharing/CancelRequestSheet';

/** Cancel a waiting request to join, asked first over Missions: its `requestId` and the mission's `name`. */
export default function CancelRequestRoute() {
  const { requestId, name } = useLocalSearchParams<{ requestId: string; name?: string }>();
  return <CancelRequestSheet requestId={requestId} name={name || 'this mission'} />;
}
