import { useRouter } from 'expo-router';
import { useEffect, useRef, useState } from 'react';
import { firstValueFrom } from 'rxjs';

import { notifyError, notifySuccess } from '@/features/feedback/feedback';
import { missionActions, observeMissionAccess } from '@/features/sharing/roles';
import { useCommandContext } from '@/lib/db/command-context-provider';
import { useAccount } from '@/stores/account';

import { renameMission } from './commands';
import { MissionNameForm } from './MissionNameForm';
import { findMission } from './repository';

export const ONLY_OWNER_RENAMES = "Only the mission's owner can rename it.";

/**
 * The rename sheet. Only the owner renames a shared mission: for one the user doesn't own (reached by its route) it shows
 * nothing editable and goes back, saying why.
 */
export function RenameMissionScreen({ missionId }: { missionId: string }) {
  const ctx = useCommandContext();
  const router = useRouter();
  const myPublicId = useAccount((s) => s.user?.public_id ?? null);
  const [name, setName] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const busy = useRef(false);

  useEffect(() => {
    let live = true;
    void Promise.all([findMission(ctx.db, missionId), firstValueFrom(observeMissionAccess(ctx.db, missionId, myPublicId))]).then(([mission, access]) => {
      if (!live) return;
      // Deleted (or unknown) while the sheet opened: nothing to rename.
      if (!mission) router.back();
      else if (!missionActions(access.role).rename) {
        notifyError(ONLY_OWNER_RENAMES);
        router.back();
      } else setName(mission.name);
    });
    return () => {
      live = false;
    };
  }, [ctx, missionId, myPublicId, router]);

  const submit = async () => {
    if (busy.current || name === null) return;
    busy.current = true;
    setError(null);
    const result = await renameMission(ctx, missionId, { name });
    if (result.ok || result.error === 'not_found') {
      if (result.ok) notifySuccess();
      router.back();
      return;
    }
    busy.current = false;
    setError(result.error === 'invalid_name' ? 'Enter a mission name.' : 'Could not rename the mission. Try again.');
  };

  // Mount the field only once the name is known, so autoFocus selects the prefilled text.
  if (name === null) return null;
  return (
    <MissionNameForm
      title="Rename mission"
      name={name}
      onChangeName={setName}
      submitLabel="Save"
      onSubmit={() => void submit()}
      onCancel={() => router.back()}
      error={error}
    />
  );
}
