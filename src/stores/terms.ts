import Storage from 'expo-sqlite/kv-store';
import { create } from 'zustand';
import { createJSONStorage, persist, type StateStorage } from 'zustand/middleware';

import type { Agreed, LegalPair } from '@/features/terms/terms-state';

type TermsState = {
  /** What this device's owner agreed to (device-wide, not per account). */
  agreed: Agreed | null;
  /** The newest copy fetched from the server. */
  latest: LegalPair | null;
  setLatest: (pair: LegalPair) => void;
  agree: (pair: LegalPair) => void;
};

export const DEFAULT_TERMS: Pick<TermsState, 'agreed' | 'latest'> = { agreed: null, latest: null };

const syncStorage: StateStorage = {
  getItem: (key) => Storage.getItemSync(key),
  setItem: (key, value) => Storage.setItemSync(key, value),
  removeItem: (key) => void Storage.removeItemSync(key),
};

export const useTerms = create<TermsState>()(
  persist(
    (set) => ({
      ...DEFAULT_TERMS,
      setLatest: (latest) => set({ latest }),
      agree: (pair) => set({ agreed: { terms: pair.terms.version, privacy: pair.privacy.version } }),
    }),
    {
      name: 'terms',
      version: 1,
      storage: createJSONStorage(() => syncStorage),
      partialize: ({ agreed, latest }) => ({ agreed, latest }),
    },
  ),
);
