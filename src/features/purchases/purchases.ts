import { Platform } from 'react-native';
import Purchases, { type CustomerInfo, type PurchasesPackage } from 'react-native-purchases';

import { request } from '@/features/account/request';
import { api } from '@/lib/api/client';
import type { ApiFailure } from '@/lib/api/errors';
import { useAccount } from '@/stores/account';

import { arrange, sold, type Offer } from './catalog';

/**
 * Store purchases through RevenueCat. The phone buys; the server decides access: after a purchase or restore the app
 * asks the server to refresh (it fetches the purchases from RevenueCat and mirrors them), and the account's
 * `subscription` and `op_passes` come back with the answer. The RevenueCat customer is the account's public ID.
 *
 * Keys: a development build (Metro, `__DEV__`) uses RevenueCat's Test Store when EXPO_PUBLIC_REVENUECAT_TEST_KEY is set
 * (never in a release build: that key crashes one on purpose); otherwise each platform's public key. No key: purchases
 * aren't offered in this build.
 */
export function purchasesKey(): string | null {
  const test = process.env.EXPO_PUBLIC_REVENUECAT_TEST_KEY;
  if (__DEV__ && test) return test;
  const key = Platform.OS === 'ios' ? process.env.EXPO_PUBLIC_REVENUECAT_IOS_KEY : Platform.OS === 'android' ? process.env.EXPO_PUBLIC_REVENUECAT_ANDROID_KEY : undefined;
  return key || null;
}

export const purchasesAvailable = (): boolean => purchasesKey() !== null;

/** Who RevenueCat was configured for (or switched to) on this launch. */
let customer: string | null = null;

/** Configures RevenueCat for the account's public ID on first use, or switches to it (another account signed in). */
export async function asCustomer(publicId: string): Promise<void> {
  const key = purchasesKey();
  if (!key) throw new Error('Purchases are not set up in this build.');
  if (customer === publicId) return;
  if (customer === null) {
    Purchases.configure({ apiKey: key, appUserID: publicId });
    customer = publicId;
    return;
  }
  const previous = customer;
  customer = publicId;
  try {
    await Purchases.logIn(publicId);
  } catch (error) {
    customer = previous;
    throw error;
  }
}

export type Offers = ReturnType<typeof arrange<PurchasesPackage>>;
export type StoreOffer = Offer<PurchasesPackage>;

/** The current offering's plans and Op Passes, with the store's prices. */
export async function loadOffers(publicId: string): Promise<Offers> {
  await asCustomer(publicId);
  const offerings = await Purchases.getOfferings();
  return arrange(offerings.current?.availablePackages ?? []);
}

/** What the server said after a purchase or restore: updated (the account has it), or it couldn't be asked. */
export type Refreshed = { ok: true } | { ok: false; failure: ApiFailure };

/** Asks the server to mirror this account's store purchases, and stores the account it answers with. */
export async function refreshAccess(): Promise<Refreshed> {
  const asked = useAccount.getState().user;
  if (!asked) return { ok: true };
  const result = await request(() => api.POST('/api/v1/subscriptions/refresh/'));
  if ('failure' in result) return { ok: false, failure: result.failure };
  // Someone else signed in meanwhile: their account isn't this answer's.
  if (useAccount.getState().user?.id === result.data.id) useAccount.getState().setUser(result.data);
  return { ok: true };
}

export type Bought =
  /** Bought (or restored), and the server has it. */
  | { kind: 'done' }
  /** Bought, but the server couldn't be asked yet: it catches up on the next refresh. */
  | { kind: 'unconfirmed'; failure: ApiFailure }
  | { kind: 'cancelled' }
  /** The store is waiting for someone's approval (Ask to Buy, a pending payment). */
  | { kind: 'pending' }
  | { kind: 'failed'; message: string };

/** RevenueCat's error codes (PURCHASES_ERROR_CODE): the buyer cancelled; the store waits for approval. */
const CANCELLED = '1';
const PENDING = '20';

type StoreError = { code?: string; userCancelled?: boolean | null; message?: string };

function storeFailure(error: unknown): Bought {
  const e = (error ?? {}) as StoreError;
  if (e.userCancelled || e.code === CANCELLED) return { kind: 'cancelled' };
  if (e.code === PENDING) return { kind: 'pending' };
  return { kind: 'failed', message: e.message ?? '' };
}

async function confirmed(): Promise<Bought> {
  const refreshed = await refreshAccess();
  return refreshed.ok ? { kind: 'done' } : { kind: 'unconfirmed', failure: refreshed.failure };
}

/**
 * Google Play keeps each tier a separate subscription: switching tiers names the one being replaced, or the buyer
 * would pay for both. The App Store does this itself within the subscription group.
 */
async function replacing(pkg: PurchasesPackage): Promise<{ oldProductIdentifier: string } | null> {
  if (Platform.OS !== 'android' || sold(pkg.product.identifier)?.kind !== 'subscription') return null;
  const info = await Purchases.getCustomerInfo();
  const old = info.activeSubscriptions.find((id) => id !== pkg.product.identifier && sold(id)?.kind === 'subscription');
  return old ? { oldProductIdentifier: old } : null;
}

/** Buys a package through the store, then has the server mirror it. */
export async function buy(publicId: string, pkg: PurchasesPackage): Promise<Bought> {
  try {
    await asCustomer(publicId);
    await Purchases.purchasePackage(pkg, null, await replacing(pkg));
  } catch (error) {
    return storeFailure(error);
  }
  return confirmed();
}

/** Restores the store account's purchases onto this account, then has the server mirror them. */
export async function restore(publicId: string): Promise<Bought> {
  try {
    await asCustomer(publicId);
    await Purchases.restorePurchases();
  } catch (error) {
    return storeFailure(error);
  }
  return confirmed();
}

/** What a customer has bought, as a string that changes when a purchase, renewal, change or expiry happens. */
export function purchasesSignature(info: CustomerInfo): string {
  if (info.allPurchasedProductIdentifiers.length === 0 && info.nonSubscriptionTransactions.length === 0) return '';
  return JSON.stringify([info.latestExpirationDate, [...info.allPurchasedProductIdentifiers].sort(), info.nonSubscriptionTransactions.length]);
}

/** For tests: forget the configured customer. */
export function resetPurchasesForTests(): void {
  customer = null;
}
