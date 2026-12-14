import { useLocalSearchParams } from 'expo-router';

import { TeamConfirmSheet, type TeamConfirmKind } from '@/features/sharing/TeamConfirmSheet';

const KINDS: readonly TeamConfirmKind[] = ['end', 'leave', 'remove', 'force_remove', 'stop_locations'];

/** End sharing, Leave, Remove or Force remove asked first, over Team: `kind`, the mission's `name`, and for a removal the `member` and `who`. */
export default function TeamConfirmRoute() {
  const { missionId, kind, name, member, who } = useLocalSearchParams<{ missionId: string; kind?: string; name?: string; member?: string; who?: string }>();
  const k = KINDS.find((x) => x === kind) ?? 'end';
  return (
    <TeamConfirmSheet
      kind={k}
      missionId={missionId}
      mission={name || 'this mission'}
      member={member ? { publicId: member, name: who || member } : undefined}
    />
  );
}
