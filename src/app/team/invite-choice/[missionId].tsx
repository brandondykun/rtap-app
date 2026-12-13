import { useLocalSearchParams } from 'expo-router';

import { InviteChoiceSheet } from '@/features/sharing/InviteChoiceSheet';

/** Team's + Invite: scan their code, or type their ID. */
export default function InviteChoiceRoute() {
  const { missionId } = useLocalSearchParams<{ missionId: string }>();
  return <InviteChoiceSheet missionId={missionId} />;
}
