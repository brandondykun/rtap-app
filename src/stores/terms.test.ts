import Storage from 'expo-sqlite/kv-store';

import type { LegalPair } from '@/features/terms/terms-state';

import { useTerms } from './terms';

const pair: LegalPair = {
  terms: { kind: 'terms', version: '2026-02-01', title: 'Terms', body: 'a' },
  privacy: { kind: 'privacy', version: '2026-03-01', title: 'Privacy', body: 'b' },
};

beforeEach(() => {
  useTerms.setState({ agreed: null, latest: null });
});

describe('terms store', () => {
  it('starts with nothing agreed or fetched', () => {
    expect(useTerms.getState().agreed).toBeNull();
    expect(useTerms.getState().latest).toBeNull();
  });

  it('agree stores both versions and persists them', () => {
    useTerms.getState().agree(pair);
    expect(useTerms.getState().agreed).toEqual({ terms: '2026-02-01', privacy: '2026-03-01' });
    expect(JSON.parse(Storage.getItemSync('terms') ?? '{}').state.agreed).toEqual({ terms: '2026-02-01', privacy: '2026-03-01' });
  });

  it('setLatest keeps the fetched pair and persists it', () => {
    useTerms.getState().setLatest(pair);
    expect(useTerms.getState().latest).toEqual(pair);
    expect(JSON.parse(Storage.getItemSync('terms') ?? '{}').state.latest).toEqual(pair);
  });
});
