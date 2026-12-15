import { useTerms } from '@/stores/terms';

import { refreshLegal } from './refresh-legal';

const json = (status: number, body: unknown) => new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });
const doc = (kind: string) => ({ kind, version: '2026-12-01', title: `T ${kind}`, body: `B ${kind}`, published_at: '2026-12-01T00:00:00Z' });

beforeEach(() => {
  useTerms.setState({ latest: null });
});

it('stores both documents when both answer', async () => {
  globalThis.fetch = jest.fn(async (input: RequestInfo | URL) => {
    const url = String((input as Request).url ?? input);
    return json(200, doc(url.includes('/terms/') ? 'terms' : 'privacy'));
  }) as unknown as typeof fetch;
  expect(await refreshLegal()).toBe('ok');
  expect(useTerms.getState().latest).toEqual({
    terms: { kind: 'terms', version: '2026-12-01', title: 'T terms', body: 'B terms' },
    privacy: { kind: 'privacy', version: '2026-12-01', title: 'T privacy', body: 'B privacy' },
  });
});

it('changes nothing when one is missing', async () => {
  globalThis.fetch = jest.fn(async (input: RequestInfo | URL) => {
    const url = String((input as Request).url ?? input);
    return url.includes('/terms/') ? json(200, doc('terms')) : json(404, { detail: 'Not found.' });
  }) as unknown as typeof fetch;
  expect(await refreshLegal()).toBe('failed');
  expect(useTerms.getState().latest).toBeNull();
});

it('changes nothing when offline', async () => {
  globalThis.fetch = jest.fn(() => Promise.reject(new TypeError('Network request failed'))) as unknown as typeof fetch;
  expect(await refreshLegal()).toBe('failed');
  expect(useTerms.getState().latest).toBeNull();
});
