export type LegalDoc = { kind: 'terms' | 'privacy'; version: string; title: string; body: string };
export type LegalPair = { terms: LegalDoc; privacy: LegalDoc };
/** The version dates of the Terms and Privacy this device's owner agreed to. */
export type Agreed = { terms: string; privacy: string };
export type Gate = 'none' | 'first' | 'updated' | 'account';

function newer(a: LegalDoc, b: LegalDoc): LegalDoc {
  return b.version > a.version ? b : a;
}

/** The newer of the fetched and bundled copy per kind, so a stale fetched copy never beats a newer build. */
export function currentDocs(latest: LegalPair | null, bundled: LegalPair | null): LegalPair | null {
  if (!latest) return bundled;
  if (!bundled) return latest;
  return { terms: newer(latest.terms, bundled.terms), privacy: newer(latest.privacy, bundled.privacy) };
}

export function deviceBehind(agreed: Agreed | null, current: LegalPair | null): boolean {
  if (!current) return false;
  if (!agreed) return true;
  return agreed.terms < current.terms.version || agreed.privacy < current.privacy.version;
}

/**
 * Which gate shows. `seenBefore`: the device was in use before it ever agreed (an install from before the Terms), so
 * it reads as an update, not a first launch. `accountPending`: the signed-in account's agreement still waiting to be
 * sent; to the current versions, it counts (the server records it once reachable).
 */
export function gateFor({
  agreed,
  current,
  accountNeedsTerms,
  accountPending,
  seenBefore,
}: {
  agreed: Agreed | null;
  current: LegalPair | null;
  accountNeedsTerms: boolean;
  accountPending: Agreed | null;
  seenBefore: boolean;
}): Gate {
  if (!current) return 'none';
  if (!agreed) return seenBefore ? 'updated' : 'first';
  if (deviceBehind(agreed, current)) return 'updated';
  if (!accountNeedsTerms) return 'none';
  const pendingCurrent = accountPending?.terms === current.terms.version && accountPending.privacy === current.privacy.version;
  return pendingCurrent ? 'none' : 'account';
}
