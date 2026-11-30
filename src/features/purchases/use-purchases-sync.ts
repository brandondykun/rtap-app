import { useEffect } from 'react';
import Purchases, { type CustomerInfo } from 'react-native-purchases';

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
}
