import { useLocalSearchParams } from 'expo-router';

import { ScanScreen } from '@/features/sharing/ScanScreen';

export default function ScanRoute() {
  const { want, missionId } = useLocalSearchParams<{ want?: string; missionId?: string }>();
  return <ScanScreen want={want === 'person' ? 'person' : 'mission'} missionId={missionId} />;
}
