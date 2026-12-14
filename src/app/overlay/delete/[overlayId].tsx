import { useLocalSearchParams } from 'expo-router';

import { DeleteOverlaySheet } from '@/features/overlays/DeleteOverlaySheet';

/** Delete overlay, asked first over the map: the overlay's `overlayId`, its `missionId` and `name`. */
export default function DeleteOverlayRoute() {
  const { overlayId, missionId, name } = useLocalSearchParams<{ overlayId: string; missionId: string; name?: string }>();
  return <DeleteOverlaySheet overlayId={overlayId} missionId={missionId} name={name || 'this overlay'} />;
}
