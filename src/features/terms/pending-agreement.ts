import { useEffect } from 'react';
import { AppState } from 'react-native';

import { flushPendingCallsign } from '@/features/account/callsign-sync';
import { request } from '@/features/account/request';
import { runPendingLiveClears } from '@/features/live/sharing-switch';
import { api, onRequestSucceeded, onTermsRefused, termsAgreed } from '@/lib/api/client';
import type { ApiFailure } from '@/lib/api/errors';
import type { components } from '@/lib/api/schema';
import { useAccount } from '@/stores/account';
import { useTerms } from '@/stores/terms';

import { refreshLegal } from './refresh-legal';

type User = components['schemas']['User'];

/** A failure that may go through later: no connection, a rate limit or a server error. A 4xx is the server's answer. */
export function failsForNow(failure: ApiFailure): boolean {
  if (failure.kind !== 'api') return true;
  return failure.status === 0 || failure.status === 429 || failure.status >= 500;
}

/** The account recorded the agreement: store its answer, then send what was held back while it was behind. */
export function accountAgreed(user: User): void {
  // Counted first: a `me/` or refusal for a request sent before this is older news (see termsAgreementCount).
  termsAgreed();
  useAccount.getState().setUser(user);
  void flushPendingCallsign();
  void runPendingLiveClears();
}

/** True while the POST is out: a second call (or the success hook after the POST itself) never sends another. */
let sending = false;

/**
 * Sends the signed-in account's agreement made while the server couldn't be reached, if there is one. Another account's
 * waits for that account. 200: the account is up to date and it's cleared. 409 `terms_changed`: newer documents came
 * out meanwhile; it's cleared and they're fetched, so the gate asks again with them. Offline or a server error: it
 * waits for the next try. Any other refusal: it's cleared, and the gate asks again.
 */
export async function sendPendingAgreement(): Promise<void> {
  if (sending) return;
  const user = useAccount.getState().user;
  const pending = useTerms.getState().pendingAccount;
  if (!user || !pending || pending.userId !== user.id) return;
  sending = true;
  try {
    const result = await request(() => api.POST('/api/v1/me/agree-terms/', { body: { terms: pending.terms, privacy: pending.privacy } }));
    // Signed out, or in as someone else, while it was out: it stays that account's.
    if (useAccount.getState().user?.id !== user.id) return;
    const clear = () => {
      if (useTerms.getState().pendingAccount === pending) useTerms.getState().setPendingAccount(null);
    };
    if ('data' in result) {
      clear();
      accountAgreed(result.data);
      return;
    }
    const f = result.failure;
    if (f.kind === 'api' && f.status === 409 && f.code === 'terms_changed') {
      clear();
      await refreshLegal();
      return;
    }
    if (!failsForNow(f)) clear();
  } finally {
    sending = false;
  }
}

/**
 * Sends a waiting account agreement as soon as the server looks reachable: on mount, whenever the app comes to the
 * foreground, after any successful signed-in request, after a `terms_needed` refusal (back online with the app open,
 * sync's own retries are refused until it goes), and after a sign-in (or a switch to another account). Mounted once at
 * the root.
 */
export function usePendingAgreementSend(): void {
  useEffect(() => {
    const stopRequests = onRequestSucceeded(() => void sendPendingAgreement());
    const stopRefused = onTermsRefused(() => void sendPendingAgreement());
    const sub = AppState.addEventListener('change', (state) => {
      if (state === 'active') void sendPendingAgreement();
    });
    const stopAccount = useAccount.subscribe((state, prev) => {
      if (state.user && state.user.id !== prev.user?.id) void sendPendingAgreement();
    });
    void sendPendingAgreement();
    return () => {
      stopRequests();
      stopRefused();
      sub.remove();
      stopAccount();
    };
  }, []);
}
