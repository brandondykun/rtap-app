import { request } from '@/features/account/request';
import { api } from '@/lib/api/client';
import { useAccount } from '@/stores/account';
import { useTerms } from '@/stores/terms';

import { accountAgreed, failsForNow } from './pending-agreement';
import { refreshLegal } from './refresh-legal';
import type { Gate, LegalPair } from './terms-state';

/**
 * Agrees to the documents shown. Signed in, the server is asked to record it first (with the shown versions; it's
 * idempotent), then the device: one Agree covers both, even before `/me` has said the account is behind. Signed out,
 * only the device records it, with no request, so it works offline. `changed`: newer documents were published
 * meanwhile; they're fetched, and nothing is recorded. No signal or a server error never blocks: the device records it,
 * and the account's agreement waits on the device (`pendingAccount`) until the server can take it, the gate counting it
 * meanwhile. `failed`: the server refused it for the account known to be behind (any other 4xx).
 */
export async function agree(gate: Gate, shown: LegalPair): Promise<'ok' | 'changed' | 'failed'> {
  const user = useAccount.getState().user;
  if (user) {
    const accountBehind = gate === 'account' || user.needs_terms;
    const versions = { terms: shown.terms.version, privacy: shown.privacy.version };
    const result = await request(() => api.POST('/api/v1/me/agree-terms/', { body: versions }));
    if ('failure' in result) {
      const f = result.failure;
      if (f.kind === 'api' && f.status === 409 && f.code === 'terms_changed') {
        await refreshLegal();
        return 'changed';
      }
      if (failsForNow(f)) useTerms.getState().setPendingAccount({ userId: user.id, ...versions });
      else if (accountBehind) return 'failed';
    } else {
      if (useTerms.getState().pendingAccount?.userId === user.id) useTerms.getState().setPendingAccount(null);
      accountAgreed(result.data);
    }
  }
  useTerms.getState().agree(shown);
  return 'ok';
}
