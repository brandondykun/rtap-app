import bundled from '@/features/terms/bundled-legal.json';
import { currentDocs, type Agreed, type LegalPair } from '@/features/terms/terms-state';
import { normalizeCallsign } from '@/lib/identity/callsign';

/**
 * Test runs only (the reset link's `ready`): the first run done as part of a fresh install. `latest`: the Terms copy
 * fetched before the reset (the reset clears it). `callsign`: the device's, as if saved on the callsign sheet.
 */
export type FirstRun = { latest: LegalPair | null; callsign?: string };

/** Why `callsign` can't be the device's (null: it can, or none was given). */
export function firstRunProblem(callsign: string | undefined): string | null {
  return callsign !== undefined && normalizeCallsign(callsign) === null ? `callsign "${callsign}" is not valid` : null;
}

/**
 * The Terms, profile and account stores as the first run's taps leave them on a fresh install: Agree on the Terms gate (to the
 * newer of `latest` and the bundled copy, as the gate shows), GET STARTED on the welcome, then on the callsign sheet
 * Save with `callsign` or, without one, Not now. A fresh install has no account, so the callsign is the device's only.
 * The accounts note is done, as a first launch leaves it (at the next start a welcome already seen would otherwise read as
 * an install from before accounts, and the note's dot would show on Menu).
 * Set in place of the defaults, never after them: Missions sends a device whose welcome isn't seen to the welcome.
 */
export function firstRunStores({ latest, callsign }: FirstRun): {
  terms: { agreed: Agreed | null; latest: LegalPair | null; pendingAccount: null };
  profile: { callsign: string | null; callsignPrompted: boolean; landingSeen: boolean };
  account: { accountsNote: 'done' };
} {
  const shown = currentDocs(latest, bundled as LegalPair);
  return {
    terms: { agreed: shown ? { terms: shown.terms.version, privacy: shown.privacy.version } : null, latest, pendingAccount: null },
    profile: { callsign: callsign === undefined ? null : normalizeCallsign(callsign), callsignPrompted: true, landingSeen: true },
    account: { accountsNote: 'done' },
  };
}
