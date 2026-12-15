import { request } from '@/features/account/request';
import { api } from '@/lib/api/client';
import { useTerms } from '@/stores/terms';

import type { LegalDoc } from './terms-state';

/** Asks the server for the current Terms and Privacy and stores them; offline, or if either is missing, nothing changes. */
export async function refreshLegal(): Promise<'ok' | 'failed'> {
  const [terms, privacy] = await Promise.all(
    (['terms', 'privacy'] as const).map((kind) => request(() => api.GET('/api/v1/legal/{kind}/', { params: { path: { kind } } }))),
  );
  if (!('data' in terms) || !terms.data || !('data' in privacy) || !privacy.data) return 'failed';
  const pick = (d: { kind: string; version: string; title: string; body: string }): LegalDoc => ({
    kind: d.kind as LegalDoc['kind'],
    version: d.version,
    title: d.title,
    body: d.body,
  });
  useTerms.getState().setLatest({ terms: pick(terms.data), privacy: pick(privacy.data) });
  return 'ok';
}
