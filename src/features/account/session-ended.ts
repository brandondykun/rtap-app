import { useEffect } from 'react';

import { notifyInfo } from '@/features/feedback/feedback';
import { useAccount } from '@/stores/account';

export const SESSION_ENDED = 'Your sign-in ended. Sign in again to use your account.';

/**
 * Tells once, on a toast, that the server ended the session, then clears the notice. Mounted with the map, where toasts
 * show: a notice raised elsewhere waits (it is persisted) until the map is in view.
 */
export function useSessionEndedNotice(): void {
  const notice = useAccount((s) => s.sessionEndedNotice);
  useEffect(() => {
    if (!notice) return;
    notifyInfo(SESSION_ENDED);
    useAccount.getState().dismissSessionEnded();
  }, [notice]);
}
