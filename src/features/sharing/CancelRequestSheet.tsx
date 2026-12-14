import { useRouter } from 'expo-router';
import { useRef, useState } from 'react';

import { FormSheet } from '@/components/ui/FormSheet';
import { SheetConfirm } from '@/components/ui/SheetPoints';
import { useInvitesStore } from '@/stores/invites';

import { cancelRequest } from './api';
import { CANCEL_REQUEST_TITLE, cancelRequestConfirm, sharingMessage } from './messages';

/**
 * Cancel a waiting request to join, asked first in a sheet over Missions (from the request's card): Keep waiting beside
 * the red Cancel request, and no ✕, as the other confirms. A refusal shows under the words; the sheet stays.
 */
export function CancelRequestSheet({ requestId, name }: { requestId: string; name: string }) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const done = useRef(false);
  const close = () => {
    if (done.current) return;
    done.current = true;
    router.back();
  };
  const cancel = async () => {
    if (busy || done.current) return;
    setBusy(true);
    setError(null);
    try {
      const r = await cancelRequest(requestId);
      if (!r.ok) return setError(sharingMessage(r.error, 'cancelRequest'));
      void useInvitesStore.getState().refresh();
      close();
    } finally {
      setBusy(false);
    }
  };
  return (
    <FormSheet testID="cancel-request" title={CANCEL_REQUEST_TITLE} onClose={close}>
      <SheetConfirm
        message={cancelRequestConfirm(name)}
        confirm={{ label: 'Cancel request', tone: 'danger', onPress: () => void cancel() }}
        cancelLabel="Keep waiting"
        onCancel={close}
        error={error}
        busy={busy}
      />
    </FormSheet>
  );
}
