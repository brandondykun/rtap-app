import { useRouter } from 'expo-router';
import { useRef, useState } from 'react';

import { FormSheet } from '@/components/ui/FormSheet';
import { SheetConfirm } from '@/components/ui/SheetPoints';
import { useMissionAccess } from '@/features/sharing/use-mission-access';
import { useCommandContext } from '@/lib/db/command-context-provider';

import { deleteOverlay } from './commands';

/**
 * Delete overlay, asked first in a sheet over the map (from the Overlays menu's bin): the overlay goes, its items stay.
 * Cancel beside the red Delete, and no ✕: it can't be undone, so one or the other is picked on purpose.
 */
export function DeleteOverlaySheet({ overlayId, missionId, name }: { overlayId: string; missionId: string; name: string }) {
  const ctx = useCommandContext();
  const router = useRouter();
  const { viewOnly } = useMissionAccess(missionId);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const done = useRef(false);
  const close = () => {
    if (done.current) return;
    done.current = true;
    router.back();
  };
  const remove = async () => {
    if (busy || done.current || viewOnly) return;
    setBusy(true);
    setError(null);
    const r = await deleteOverlay(ctx, overlayId);
    setBusy(false);
    if (!r.ok) return setError('Could not delete the overlay. Tap Delete again.');
    close();
  };
  return (
    <FormSheet testID="delete-overlay" title="Delete overlay?" onClose={close}>
      <SheetConfirm
        message={`Delete ${name}? Its items are not deleted. Any item that is not in another overlay moves back to Base.`}
        confirm={{ label: 'Delete', tone: 'danger', onPress: () => void remove() }}
        onCancel={close}
        error={error}
        busy={busy}
      />
    </FormSheet>
  );
}
