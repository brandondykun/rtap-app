import { useEffect, useRef } from 'react';
import Purchases, { type CustomerInfo } from 'react-native-purchases';

import type { components } from '@/lib/api/schema';
import { useAccount } from '@/stores/account';

import { asCustomer, purchasesAvailable, purchasesSignature, refreshAccess } from './purchases';

/**
 * Keeps the server in step with the store while the app runs: RevenueCat checks the store account on launch and when
 * the app comes back (it caches for a few minutes), and when what was bought changes (a renewal, an upgrade, an expiry,
 * a pass) the server is asked to refresh. The webhook does the same from RevenueCat's side; this covers a server
 * without one (local development) and makes a renewal show at once. Customers who never bought anything cost nothing.
 * Mounted once at the root.
 */
export function usePurchasesSync(): void {
  const publicId = useAccount((s) => s.user?.public_id ?? null);
  useEffect(() => {
    if (!publicId || !purchasesAvailable()) return;
    let last: string | null = null;
    let active = true;
    const changed = (info: CustomerInfo) => {
      const signature = purchasesSignature(info);
      if (!active || signature === '' || signature === last) return;
      last = signature;
      void refreshAccess();
    };
    asCustomer(publicId)
      .then(() => active && Purchases.addCustomerInfoUpdateListener(changed))
      .catch((error: unknown) => console.warn('[purchases] not set up', error));
    return () => {
      active = false;
      Purchases.removeCustomerInfoUpdateListener(changed);
    };
  }, [publicId]);
  useRenewalCatchUp();
}

type Source = components['schemas']['SourceEnum'];
const STORE_SOURCES: ReadonlySet<Source> = new Set<Source>(['app_store', 'play_store', 'test_store']);
/** After a store plan's end, when to ask the server whether it renewed: a renewal can land a little late. */
export const CATCH_UP_AFTER_MS = [5_000, 60_000, 5 * 60_000];
/** An end further off than this isn't watched: the app won't stay open that long (and setTimeout tops out at ~24.8 days). */
const MAX_WAIT_MS = 24 * 3600_000;

/**
 * When the account's store plan reaches its end while the app is open, asks the server to refresh: the server reads
 * the renewal from RevenueCat, so a running mission carries on without waiting for the webhook (or, locally, without
 * one). The checks stay armed if the first one finds the plan ended (the account then has no plan), in case the
 * renewal lands late; a new end replaces them, and signing out or switching accounts drops them.
 */
function useRenewalCatchUp(): void {
  const userId = useAccount((s) => s.user?.id ?? null);
  const endsAt = useAccount((s) => {
    const plan = s.user?.subscription;
    return plan && STORE_SOURCES.has(plan.source) ? plan.expires_at : null;
  });
  const armed = useRef<{ userId: string; endsAt: string; timers: ReturnType<typeof setTimeout>[] } | null>(null);

  useEffect(() => {
    const disarm = () => {
      armed.current?.timers.forEach(clearTimeout);
      armed.current = null;
    };
    if (!userId || !purchasesAvailable()) return disarm();
    if (armed.current && armed.current.userId !== userId) disarm();
    if (!endsAt || armed.current?.endsAt === endsAt) return;
    disarm();
    const end = Date.parse(endsAt);
    const timers = CATCH_UP_AFTER_MS.map((after) => Math.max(end + after - Date.now(), 0))
      .filter((wait) => wait <= MAX_WAIT_MS)
      .map((wait) => setTimeout(() => void refreshAccess(), wait));
    armed.current = { userId, endsAt, timers };
  }, [userId, endsAt]);

  useEffect(
    () => () => {
      armed.current?.timers.forEach(clearTimeout);
      armed.current = null;
    },
    [],
  );
}
