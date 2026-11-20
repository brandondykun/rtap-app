import Storage from 'expo-sqlite/kv-store';
import { create } from 'zustand';
import { createJSONStorage, persist, type StateStorage } from 'zustand/middleware';

import { api, onSessionEnded, refreshSettled } from '@/lib/api/client';
import type { components } from '@/lib/api/schema';
import { clearTokens, loadTokens, saveTokens } from '@/lib/api/tokens';

type User = components['schemas']['User'];
type AuthResponse = components['schemas']['AuthResponse'];

/**
 * The account on this phone. The tokens are never here: they live in secure storage only (`@/lib/api/tokens`). No
 * account change (sign out, session ended, deleted, offline) touches local missions, items or settings.
 */
type AccountValues = {
  /** The signed-in user, null when signed out. */
  user: User | null;
  /** A callsign chosen before the account was confirmed, to send once it is. */
  pendingCallsign: string | null;
  /** The one-time "accounts are here" note: `show` for an install that predates accounts, `done` once answered. */
  accountsNote: 'unset' | 'show' | 'done';
  /** The server ended the session; the note shows until dismissed or the next sign-in. */
  sessionEndedNotice: boolean;
};

type AccountActions = {
  /** Saves the tokens (secure storage) and the user after a sign-in, registration or restore. */
  signedIn: (res: AuthResponse) => Promise<void>;
  setUser: (user: User) => void;
  /** Tells the server when it can be reached, then clears the tokens and user whatever happened. */
  signOut: () => Promise<void>;
  /** The server ended the session: clear the tokens and user, and tell the user if they were signed in. */
  sessionEnded: () => void;
  dismissSessionEnded: () => void;
  setPendingCallsign: (callsign: string | null) => void;
  /** Decides the accounts note once: shown to an existing install (landing seen), not to a new one. */
  initAccountsNote: (landingSeen: boolean) => void;
  answerAccountsNote: () => void;
  /** Clears tokens left without a signed-in user (the iOS keychain outlives a reinstall). Call once at start. */
  forgetOrphanTokens: () => Promise<void>;
};

export type AccountState = AccountValues & AccountActions;

export const DEFAULT_ACCOUNT: AccountValues = { user: null, pendingCallsign: null, accountsNote: 'unset', sessionEndedNotice: false };

export const isSignedIn = (state: Pick<AccountValues, 'user'>) => state.user !== null;

const syncStorage: StateStorage = {
  getItem: (key) => Storage.getItemSync(key),
  setItem: (key, value) => Storage.setItemSync(key, value),
  removeItem: (key) => void Storage.removeItemSync(key),
};

const isRecord = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);

function isUser(v: unknown): v is User {
  return (
    isRecord(v) &&
    typeof v.id === 'string' &&
    typeof v.email === 'string' &&
    typeof v.email_confirmed === 'boolean' &&
    typeof v.public_id === 'string' &&
    typeof v.date_joined === 'string' &&
    (v.preferred_callsign === undefined || typeof v.preferred_callsign === 'string')
  );
}

/** Validates persisted values field by field; anything invalid keeps the current value. */
function mergePersisted(persisted: unknown, current: AccountState): AccountState {
  const p = isRecord(persisted) ? persisted : {};
  const note = p.accountsNote;
  return {
    ...current,
    user: p.user === null || isUser(p.user) ? (p.user as User | null) : current.user,
    pendingCallsign: p.pendingCallsign === null || typeof p.pendingCallsign === 'string' ? p.pendingCallsign : current.pendingCallsign,
    accountsNote: note === 'unset' || note === 'show' || note === 'done' ? note : current.accountsNote,
    sessionEndedNotice: typeof p.sessionEndedNotice === 'boolean' ? p.sessionEndedNotice : current.sessionEndedNotice,
  };
}

/** Never throws: a sign-out or ended session must leave the phone signed out even if secure storage misbehaves. */
const clearTokensQuietly = () => clearTokens().catch(() => {});

export const useAccount = create<AccountState>()(
  persist(
    (set, get) => ({
      ...DEFAULT_ACCOUNT,
      signedIn: async (res) => {
        await saveTokens(res.tokens);
        set({ user: res.user, sessionEndedNotice: false });
      },
      setUser: (user) => set({ user }),
      signOut: async () => {
        try {
          if (await loadTokens()) await api.POST('/api/v1/auth/logout/');
        } catch {
          // Offline or unavailable: the server ends the session on its own when the refresh token expires.
        }
        await refreshSettled();
        await clearTokensQuietly();
        // Signing out on purpose isn't a session that ended, even if the logout found it already ended.
        set({ user: null, sessionEndedNotice: false });
      },
      sessionEnded: () => {
        void clearTokensQuietly();
        set({ user: null, sessionEndedNotice: get().user !== null || get().sessionEndedNotice });
      },
      dismissSessionEnded: () => set({ sessionEndedNotice: false }),
      setPendingCallsign: (pendingCallsign) => set({ pendingCallsign }),
      initAccountsNote: (landingSeen) => {
        if (get().accountsNote === 'unset') set({ accountsNote: landingSeen ? 'show' : 'done' });
      },
      answerAccountsNote: () => set({ accountsNote: 'done' }),
      forgetOrphanTokens: async () => {
        if (get().user === null) await clearTokensQuietly();
      },
    }),
    {
      name: 'account',
      version: 1,
      storage: createJSONStorage(() => syncStorage),
      merge: mergePersisted,
      partialize: ({ user, pendingCallsign, accountsNote, sessionEndedNotice }) => ({ user, pendingCallsign, accountsNote, sessionEndedNotice }),
    },
  ),
);

onSessionEnded(() => useAccount.getState().sessionEnded());
