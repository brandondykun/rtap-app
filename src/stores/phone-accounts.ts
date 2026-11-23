import Storage from 'expo-sqlite/kv-store';
import { create } from 'zustand';
import { createJSONStorage, persist, type StateStorage } from 'zustand/middleware';

import type { components } from '@/lib/api/schema';

type User = components['schemas']['User'];

/** An account that has signed in on this phone, and the missions file that is its own. */
export type PhoneAccount = { userId: string; publicId: string; callsign: string; email: string; file: string };

/** The first account on the phone keeps the file every install already has. Task 2's test asserts it matches `DEFAULT_DB_FILE`. */
const FIRST_FILE = 'rtap.db';

type PhoneAccountsValues = {
  accounts: PhoneAccount[];
  /** The account whose missions file is open, null before any account has been remembered. */
  openUserId: string | null;
  /** Shown once after a switch: the account that was signed in and the one whose missions were kept. */
  switchNote: { shown: string; kept: string } | null;
};

type PhoneAccountsActions = {
  /**
   * Adds the account with a new file, or refreshes the name fields of an existing entry, keeping its file. `callsign`
   * (the account's unsent edit, newer than the user's) is used in place of the user's when given.
   */
  remember: (user: User, opts?: { callsign?: string }) => PhoneAccount;
  /** Sets the callsign of an account on the list (empty: none); the open account's follows the phone's. */
  setAccountCallsign: (userId: string, callsign: string) => void;
  setOpen: (userId: string) => void;
  setSwitchNote: (note: PhoneAccountsValues['switchNote']) => void;
};

export type PhoneAccountsState = PhoneAccountsValues & PhoneAccountsActions;

export const DEFAULT_PHONE_ACCOUNTS: PhoneAccountsValues = { accounts: [], openUserId: null, switchNote: null };

export const openAccount = (state: Pick<PhoneAccountsValues, 'accounts' | 'openUserId'>): PhoneAccount | null =>
  state.accounts.find((a) => a.userId === state.openUserId) ?? null;

export const fileOnLaunch = (state: Pick<PhoneAccountsValues, 'accounts' | 'openUserId'>): string => openAccount(state)?.file ?? FIRST_FILE;

export const accountName = (a: PhoneAccount): string => a.callsign || a.email;

const syncStorage: StateStorage = {
  getItem: (key) => Storage.getItemSync(key),
  setItem: (key, value) => Storage.setItemSync(key, value),
  removeItem: (key) => void Storage.removeItemSync(key),
};

const isRecord = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);

const isPhoneAccount = (v: unknown): v is PhoneAccount =>
  isRecord(v) &&
  typeof v.userId === 'string' &&
  typeof v.publicId === 'string' &&
  typeof v.callsign === 'string' &&
  typeof v.email === 'string' &&
  typeof v.file === 'string';

const isSwitchNote = (v: unknown): v is { shown: string; kept: string } => isRecord(v) && typeof v.shown === 'string' && typeof v.kept === 'string';

/** Validates persisted values field by field; anything invalid keeps the current value (bad list entries are dropped). */
function mergePersisted(persisted: unknown, current: PhoneAccountsState): PhoneAccountsState {
  const p = isRecord(persisted) ? persisted : {};
  return {
    ...current,
    accounts: Array.isArray(p.accounts) ? p.accounts.filter(isPhoneAccount) : current.accounts,
    openUserId: p.openUserId === null || typeof p.openUserId === 'string' ? p.openUserId : current.openUserId,
    switchNote: p.switchNote === null || isSwitchNote(p.switchNote) ? p.switchNote : current.switchNote,
  };
}

export const usePhoneAccounts = create<PhoneAccountsState>()(
  persist(
    (set, get) => ({
      ...DEFAULT_PHONE_ACCOUNTS,
      remember: (user, opts) => {
        const { accounts } = get();
        const existing = accounts.find((a) => a.userId === user.id);
        const entry: PhoneAccount = {
          userId: user.id,
          publicId: user.public_id,
          callsign: opts?.callsign ?? user.preferred_callsign ?? '',
          email: user.email,
          file: existing?.file ?? (accounts.some((a) => a.file === FIRST_FILE) ? `rtap-${user.id}.db` : FIRST_FILE),
        };
        set({ accounts: existing ? accounts.map((a) => (a.userId === user.id ? entry : a)) : [...accounts, entry] });
        return entry;
      },
      setAccountCallsign: (userId, callsign) => {
        const { accounts } = get();
        if (!accounts.some((a) => a.userId === userId && a.callsign !== callsign)) return;
        set({ accounts: accounts.map((a) => (a.userId === userId ? { ...a, callsign } : a)) });
      },
      setOpen: (openUserId) => set({ openUserId }),
      setSwitchNote: (switchNote) => set({ switchNote }),
    }),
    {
      name: 'phone-accounts',
      version: 1,
      storage: createJSONStorage(() => syncStorage),
      merge: mergePersisted,
      partialize: ({ accounts, openUserId, switchNote }) => ({ accounts, openUserId, switchNote }),
    },
  ),
);

/** The upgrade path: an install that predates this list, with someone signed in, gives that account the existing file. */
export function adoptSignedIn(user: User | null): void {
  const { accounts, remember, setOpen } = usePhoneAccounts.getState();
  if (!user || accounts.length > 0) return;
  setOpen(remember(user).userId);
}
