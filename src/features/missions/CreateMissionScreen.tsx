import { useRouter } from 'expo-router';
import { useEffect, useRef, useState } from 'react';
import { notifySuccess } from '@/features/feedback/feedback';
import { useCommandContext } from '@/lib/db/command-context-provider';

import { createMission } from './commands';
import { MissionNameForm } from './MissionNameForm';
import { suggestMissionName } from './repository';

/**
 * New mission: its name, then its map in the sheet's place; or, with `stay` (made from the empty Missions screen), back
 * to Missions, where the new card shows and Get started moves on to the next step.
 */
export function CreateMissionScreen({ stay = false }: { stay?: boolean }) {
  const ctx = useCommandContext();
  const router = useRouter();
  const [name, setName] = useState('');
  const [error, setError] = useState<string | null>(null);
  // A ref, not state: a second tap in the same frame must see the first tap's lock.
  const busy = useRef(false);

  useEffect(() => {
    let live = true;
    void suggestMissionName(ctx.db).then((suggestion) => {
      // Only prefill while the field is still empty (the user may already be typing).
      if (live) setName((current) => (current === '' ? suggestion : current));
    });
    return () => {
      live = false;
    };
  }, [ctx]);

  const submit = async () => {
    if (busy.current) return;
    busy.current = true;
    setError(null);
    const result = await createMission(ctx, { name });
    if (result.ok && stay) {
      notifySuccess();
      router.back();
      return;
    }
    if (result.ok) {
      // Stay locked: the sheet is being replaced by the map.
      router.replace({ pathname: '/missions/[missionId]', params: { missionId: result.value.id } });
      return;
    }
    busy.current = false;
    setError(result.error === 'invalid_name' ? 'Enter a mission name.' : 'Could not create the mission. Try again.');
  };

  return (
    <MissionNameForm
      title="New mission"
      name={name}
      onChangeName={setName}
      submitLabel="Create"
      onSubmit={() => void submit()}
      onCancel={() => router.back()}
      error={error}
    />
  );
}
