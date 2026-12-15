import Storage from 'expo-sqlite/kv-store';
import { create } from 'zustand';
import { createJSONStorage, persist, type StateStorage } from 'zustand/middleware';

import type { Agreed, LegalPair } from '@/features/terms/terms-state';

type TermsState = {
  /** What this device's owner agreed to (device-wide, not per account). */
  agreed: Agreed | null;
  /** The newest copy fetched from the server. */
  latest: LegalPair | null;
  /**
   * An account's agreement made with no answer from the server (offline, a server error): sent on the next success,
   * foreground or sign-in. Until then it satisfies the gate for that account, if it is to the current versions.
   */
  pendingAccount: PendingAccountAgreement | null;
  setLatest: (pair: LegalPair) => void;
  agree: (pair: LegalPair) => void;
  setPendingAccount: (pending: PendingAccountAgreement | null) => void;
};

export type PendingAccountAgreement = Agreed & { userId: string };

export const DEFAULT_TERMS: Pick<TermsState, 'agreed' | 'latest' | 'pendingAccount'> = { agreed: null, latest: null, pendingAccount: null };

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
      setPendingAccount: (pendingAccount) => set({ pendingAccount }),
    }),
    {
      name: 'terms',
      version: 1,
      storage: createJSONStorage(() => syncStorage),
      partialize: ({ agreed, latest, pendingAccount }) => ({ agreed, latest, pendingAccount }),
    },
  ),
);
