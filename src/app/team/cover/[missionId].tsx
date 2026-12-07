import { useLocalSearchParams } from 'expo-router';

import { CoverSheet } from '@/features/sharing/CoverSheet';

/** Start with… or Use an Op Pass, over Team: `mode`, and the mission's `players` and `seats` as Team shows them. */
export default function CoverRoute() {
  const { missionId, mode, players, seats } = useLocalSearchParams<{ missionId: string; mode?: string; players?: string; seats?: string }>();
  return <CoverSheet missionId={missionId} mode={mode === 'add' ? 'add' : 'start'} players={Number(players) || 1} seats={Number(seats) || 0} />;
}
