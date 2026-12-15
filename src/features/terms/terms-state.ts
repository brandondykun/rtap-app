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

export function gateFor({
  agreed,
  current,
  accountNeedsTerms,
}: {
  agreed: Agreed | null;
  current: LegalPair | null;
  accountNeedsTerms: boolean;
}): Gate {
  if (!current) return 'none';
  if (!agreed) return 'first';
  if (deviceBehind(agreed, current)) return 'updated';
  return accountNeedsTerms ? 'account' : 'none';
}
