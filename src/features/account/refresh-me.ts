import { api, termsAgreementCount } from '@/lib/api/client';
import { useAccount } from '@/stores/account';

import { callsignFlushCount, reconcileCallsign } from './callsign-sync';
import { request } from './request';

/**
 * Asks the server for the signed-in user and stores it (offline, nothing changes). The server's answer is dropped when
 * someone else signed in since, or when a callsign edit or an agreement to the Terms reached the account after it was
 * asked for: then it is older than the user already stored.
 */
export async function refreshMe(): Promise<void> {
  const flushesBefore = callsignFlushCount();
  const agreedBefore = termsAgreementCount();
  const result = await request(() => api.GET('/api/v1/me/'));
  const current = useAccount.getState().user;
  if (callsignFlushCount() !== flushesBefore || termsAgreementCount() !== agreedBefore) return;
  if ('data' in result && current && current.id === result.data.id) {
    useAccount.getState().setUser(result.data);
    void reconcileCallsign(result.data);
  }
}
