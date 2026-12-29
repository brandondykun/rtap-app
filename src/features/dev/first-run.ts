import { saveCallsign } from '@/features/account/callsign-sync';
import bundled from '@/features/terms/bundled-legal.json';
import { currentDocs, type LegalPair } from '@/features/terms/terms-state';
import { normalizeCallsign } from '@/lib/identity/callsign';
import { useProfile } from '@/stores/profile';
import { useTerms } from '@/stores/terms';

/**
 * Test runs only (the reset link's `ready`): records what the first run's taps would, after a fresh install, so the app
 * opens on Missions, signed out: Agree on the Terms gate (to the newer of `latest`, the copy fetched before the reset,
 * and the bundled one, as the gate shows), GET STARTED on the welcome, then on the callsign sheet Save with `callsign`
 * or, without one, Not now. A callsign that isn't valid records nothing and says so.
 */
export function skipFirstRun(latest: LegalPair | null, callsign: string | undefined): string | null {
  if (callsign !== undefined && normalizeCallsign(callsign) === null) return `callsign "${callsign}" is not valid`;
  const terms = useTerms.getState();
  if (latest) terms.setLatest(latest);
  const shown = currentDocs(latest, bundled as LegalPair);
  if (shown) terms.agree(shown);
  const profile = useProfile.getState();
  profile.markLandingSeen();
  if (callsign !== undefined) saveCallsign(callsign);
  else profile.dismissCallsignPrompt();
  return null;
}
