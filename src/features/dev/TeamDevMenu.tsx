import { request } from '@/features/account/request';
import { api } from '@/lib/api/client';
import { failureMessage } from '@/lib/api/errors';
import type { components } from '@/lib/api/schema';
import { setMissionSharing } from '@/stores/mission-sharing';
import { useToast } from '@/stores/toast';

import { DevMenu, type DevAction } from './DevMenu';

type MissionSharing = components['schemas']['MissionSharing'];

const path = (missionId: string) => ({ params: { path: { mission_id: missionId } } });

/**
 * Development builds only (the caller checks `__DEV__`): on Team, for a shared mission's host, try the sharing rules
 * without a day's wait or a dozen phones. Make idle moves its last use back past the idle limit; the seat actions add
 * placeholder players (accounts at @placeholder.invalid) up to the plan's seats or one over, or remove them. Each shows
 * the server's new answer. 404 (and a toast) when the server's test grants are off.
 */
export function TeamDevMenu({ missionId, status }: { missionId: string; status: MissionSharing | null }) {
  const toast = (message: string, kind: 'info' | 'error' = 'info') => useToast.getState().show(message, kind);
  const show = (next: MissionSharing, message: string) => {
    setMissionSharing(missionId, next);
    toast(message);
  };

  const makeIdle = async () => {
    const result = await request(() => api.POST('/api/v1/missions/{mission_id}/dev/idle/', path(missionId)));
    if ('failure' in result) return toast(failureMessage(result.failure), 'error');
    show(result.data, `Made idle: ${result.data.state}.`);
  };
  const fill = async (players: number) => {
    const result = await request(() => api.POST('/api/v1/missions/{mission_id}/dev/seats/', { ...path(missionId), body: { players } }));
    if ('failure' in result) return toast(failureMessage(result.failure), 'error');
    show(result.data, `Players: ${result.data.players}${result.data.seats === null ? '' : ` / ${result.data.seats}`}.`);
  };
  const empty = async () => {
    const result = await request(() => api.DELETE('/api/v1/missions/{mission_id}/dev/seats/', path(missionId)));
    if ('failure' in result) return toast(failureMessage(result.failure), 'error');
    toast('Removed the placeholder players.');
  };

  const seats = status?.seats ?? null;
  const actions: DevAction[] = [
    { label: 'Make idle (24 h unused)', icon: 'timer-sand-complete', onPress: () => void makeIdle() },
    ...(seats === null
      ? []
      : [
          { label: `Fill seats: ${seats} (full)`, icon: 'account-multiple-plus-outline' as const, onPress: () => void fill(seats) },
          { label: `Fill seats: ${seats + 1} (one over)`, icon: 'account-multiple-plus' as const, onPress: () => void fill(seats + 1) },
        ]),
    { label: 'Remove placeholder players', icon: 'account-multiple-remove-outline', onPress: () => void empty() },
  ];
  return <DevMenu actions={actions} />;
}
