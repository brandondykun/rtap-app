import { request } from '@/features/account/request';
import { api } from '@/lib/api/client';
import { useAccount } from '@/stores/account';
import { useTerms } from '@/stores/terms';

import { refreshLegal } from './refresh-legal';
import type { Gate, LegalPair } from './terms-state';

/**
 * Agrees to the documents shown. When signed in and the account is behind, the server records it first (with the shown
 * versions), then the device: one Agree covers both. Otherwise only the device records it, with no request, so it works
 * offline. `changed`: newer documents were published meanwhile; they're fetched, and nothing is recorded.
 */
export async function agree(gate: Gate, shown: LegalPair): Promise<'ok' | 'changed' | 'offline' | 'failed'> {
  const user = useAccount.getState().user;
  if (user && (gate === 'account' || user.needs_terms)) {
    const result = await request(() =>
      api.POST('/api/v1/me/agree-terms/', { body: { terms: shown.terms.version, privacy: shown.privacy.version } }),
    );
    if ('failure' in result) {
      const f = result.failure;
      if (f.kind === 'offline') return 'offline';
      if (f.kind === 'api' && f.status === 409 && f.code === 'terms_changed') {
        await refreshLegal();
        return 'changed';
      }
      return 'failed';
    }
    useAccount.getState().setUser(result.data);
  }
  useTerms.getState().agree(shown);
  return 'ok';
}
