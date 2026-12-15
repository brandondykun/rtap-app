import Storage from 'expo-sqlite/kv-store';
import { create } from 'zustand';
import { createJSONStorage, persist, type StateStorage } from 'zustand/middleware';

import { forgetTokens, logout, onSessionEnded, onTermsNeeded } from '@/lib/api/client';
import type { components } from '@/lib/api/schema';
import { loadTokens, saveTokens } from '@/lib/api/tokens';

import { usePhoneAccounts } from './phone-accounts';

type User = components['schemas']['User'];
type AuthResponse = components['schemas']['AuthResponse'];

/**
 * The account on this phone. The tokens are never here: they live in secure storage only (`@/lib/api/tokens`). No
 * account change (sign out, session ended, deleted, offline) touches local missions, items or settings.
 */
type AccountValues = {
  /** The signed-in user, null when signed out. */
  user: User | null;
  /**
   * Callsign edits the accounts haven't taken yet, by account id (offline, signed out, or the PATCH still out). Each is
   * only ever sent to its own account: on the next success or foreground while it is signed in, or at its next sign-in.
   * Another account signing in leaves them all. An empty value clears that account's callsign.
   */
  pendingCallsigns: Record<string, string>;
  /** The one-time "accounts are here" note: `show` for an install that predates accounts, `done` once answered. */
  accountsNote: 'unset' | 'show' | 'done';
  /** The server ended the session; the note shows until dismissed or the next sign-in. */
  sessionEndedNotice: boolean;
};

type AccountActions = {
  /** Saves the tokens (secure storage) and the user after a sign-in, registration or restore. */
  signedIn: (res: AuthResponse) => Promise<void>;
  setUser: (user: User) => void;
  /** Clears the tokens and user at once, then tells the server best-effort without waiting for it. */
  signOut: () => Promise<void>;
  /** The server ended the session: clear the tokens and user, and tell the user if they were signed in. */
  sessionEnded: () => void;
  dismissSessionEnded: () => void;
  /** The server says the account is behind on the Terms: the gate shows at once, without a request. Nothing when signed out. */
  markNeedsTerms: () => void;
  /** Records an account's unsent callsign edit; null removes it. */
  setPendingCallsign: (userId: string, value: string | null) => void;
  /** Decides the accounts note once: shown to an existing install (landing seen), not to a new one. */
  initAccountsNote: (landingSeen: boolean) => void;
  answerAccountsNote: () => void;
  /** Clears tokens left without a signed-in user (the iOS keychain outlives a reinstall). Call once at start. */
  forgetOrphanTokens: () => Promise<void>;
};

export type AccountState = AccountValues & AccountActions;

export const DEFAULT_ACCOUNT: AccountValues = { user: null, pendingCallsigns: {}, accountsNote: 'unset', sessionEndedNotice: false };

export const isSignedIn = (state: Pick<AccountValues, 'user'>) => state.user !== null;

const syncStorage: StateStorage = {
  getItem: (key) => Storage.getItemSync(key),
  setItem: (key, value) => Storage.setItemSync(key, value),
  removeItem: (key) => void Storage.removeItemSync(key),
};

const isRecord = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);

/**
 * The stored pending edits, dropping any entry that isn't a string. An install from before this kept one edit as
 * `pendingCallsign: { userId, value }`: it becomes that account's.
 */
function pendingOf(p: Record<string, unknown>, current: Record<string, string>): Record<string, string> {
  const old = p.pendingCallsign;
  const migrated = isRecord(old) && typeof old.userId === 'string' && typeof old.value === 'string' ? { [old.userId]: old.value } : {};
  if (!isRecord(p.pendingCallsigns)) return 'pendingCallsign' in p ? migrated : current;
  const kept = Object.entries(p.pendingCallsigns).filter((e): e is [string, string] => typeof e[1] === 'string');
  return { ...migrated, ...Object.fromEntries(kept) };
}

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
    pendingCallsigns: pendingOf(p, current.pendingCallsigns),
    accountsNote: note === 'unset' || note === 'show' || note === 'done' ? note : current.accountsNote,
    sessionEndedNotice: typeof p.sessionEndedNotice === 'boolean' ? p.sessionEndedNotice : current.sessionEndedNotice,
  };
}

/** Never throws: a sign-out or ended session must leave the phone signed out even if secure storage misbehaves. */
const clearTokensQuietly = () => forgetTokens().catch(() => {});

export const useAccount = create<AccountState>()(
  persist(
    (set, get) => ({
      ...DEFAULT_ACCOUNT,
      signedIn: async (res) => {
        await saveTokens(res.tokens);
        set({ user: res.user, sessionEndedNotice: false });
      },
      setUser: (user) => {
        set({ user });
        // Refresh the name on the phone's list, only for an account already in it: adding happens at sign-in.
        const phone = usePhoneAccounts.getState();
        // An unsent edit is the account's latest callsign: the server's older one doesn't replace it on the list.
        if (phone.accounts.some((a) => a.userId === user.id)) phone.remember(user, { callsign: get().pendingCallsigns[user.id] });
      },
      signOut: async () => {
        // Forget the session on the phone first, so a hanging network or a killed app can't undo the sign-out.
        const tokens = await loadTokens();
        await clearTokensQuietly();
        set({ user: null, sessionEndedNotice: false });
        // Then tell the server, without waiting. If it never hears, the session ends when its refresh token expires.
        if (tokens) logout(tokens.access);
      },
      sessionEnded: () => {
        void clearTokensQuietly();
        set({ user: null, sessionEndedNotice: get().user !== null || get().sessionEndedNotice });
      },
      dismissSessionEnded: () => set({ sessionEndedNotice: false }),
      markNeedsTerms: () => {
        const { user } = get();
        if (user) set({ user: { ...user, needs_terms: true } });
      },
      setPendingCallsign: (userId, value) => {
        const { [userId]: _, ...others } = get().pendingCallsigns;
        set({ pendingCallsigns: value === null ? others : { ...others, [userId]: value } });
      },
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
      partialize: ({ user, pendingCallsigns, accountsNote, sessionEndedNotice }) => ({ user, pendingCallsigns, accountsNote, sessionEndedNotice }),
    },
  ),
);

onSessionEnded(() => useAccount.getState().sessionEnded());
onTermsNeeded(() => useAccount.getState().markNeedsTerms());
