import bundled from '@/features/terms/bundled-legal.json';
import { currentDocs, gateFor, type LegalPair } from '@/features/terms/terms-state';

import { firstRunProblem, firstRunStores } from './first-run';

const BUNDLED = bundled as LegalPair;
const NEWER: LegalPair = {
  terms: { ...BUNDLED.terms, version: '2099-01-01' },
  privacy: { ...BUNDLED.privacy, version: '2099-01-02' },
};

const gateWith = (terms: ReturnType<typeof firstRunStores>['terms']) =>
  gateFor({ agreed: terms.agreed, current: currentDocs(terms.latest, BUNDLED), accountNeedsTerms: false, accountPending: null, seenBefore: false });

it('is the stores after the first run: the Terms agreed, the welcome seen and the callsign sheet answered (Not now)', () => {
  const { terms, profile } = firstRunStores({ latest: null });

  expect(terms).toEqual({ agreed: { terms: BUNDLED.terms.version, privacy: BUNDLED.privacy.version }, latest: null, pendingAccount: null });
  expect(gateWith(terms)).toBe('none');
  expect(profile).toEqual({ callsign: null, callsignPrompted: true, landingSeen: true });
});

it('has the accounts note done, as a first launch leaves it (the welcome seen at the next start must not read as an install from before accounts)', () => {
  expect(firstRunStores({ latest: null }).account).toEqual({ accountsNote: 'done' });
});

it('agrees to the copy fetched before the reset when it is newer than the bundled one, and keeps it', () => {
  const { terms } = firstRunStores({ latest: NEWER });

  expect(terms.agreed).toEqual({ terms: '2099-01-01', privacy: '2099-01-02' });
  expect(terms.latest).toEqual(NEWER);
  expect(gateWith(terms)).toBe('none');
});

it("has the callsign given as the device's, as Save on the callsign sheet would", () => {
  expect(firstRunStores({ latest: null, callsign: 'viper 2' }).profile).toEqual({ callsign: 'VIPER 2', callsignPrompted: true, landingSeen: true });
});

it('says so for a callsign that is not valid', () => {
  expect(firstRunProblem('!!')).toBe('callsign "!!" is not valid');
  expect(firstRunProblem('viper 2')).toBeNull();
  expect(firstRunProblem(undefined)).toBeNull();
});
