import bundled from '@/features/terms/bundled-legal.json';
import { currentDocs, gateFor, type LegalPair } from '@/features/terms/terms-state';
import { DEFAULT_ACCOUNT, useAccount } from '@/stores/account';
import { DEFAULT_PHONE_ACCOUNTS, usePhoneAccounts } from '@/stores/phone-accounts';
import { DEFAULT_PROFILE, useProfile } from '@/stores/profile';
import { DEFAULT_TERMS, useTerms } from '@/stores/terms';

import { skipFirstRun } from './first-run';

const BUNDLED = bundled as LegalPair;
const NEWER: LegalPair = {
  terms: { ...BUNDLED.terms, version: '2099-01-01' },
  privacy: { ...BUNDLED.privacy, version: '2099-01-02' },
};

const gateNow = () =>
  gateFor({
    agreed: useTerms.getState().agreed,
    current: currentDocs(useTerms.getState().latest, BUNDLED),
    accountNeedsTerms: false,
    accountPending: null,
    seenBefore: false,
  });

beforeEach(() => {
  useTerms.setState(DEFAULT_TERMS);
  useProfile.setState(DEFAULT_PROFILE);
  useAccount.setState(DEFAULT_ACCOUNT);
  usePhoneAccounts.setState(DEFAULT_PHONE_ACCOUNTS);
});

it('records what the first run would: the Terms agreed, the welcome seen and the callsign sheet answered', () => {
  expect(skipFirstRun(null, undefined)).toBeNull();

  expect(useTerms.getState().agreed).toEqual({ terms: BUNDLED.terms.version, privacy: BUNDLED.privacy.version });
  expect(gateNow()).toBe('none');
  expect(useProfile.getState()).toMatchObject({ landingSeen: true, callsignPrompted: true, callsign: null });
});

it('agrees to the copy fetched before the reset when it is newer than the bundled one, and keeps it', () => {
  expect(skipFirstRun(NEWER, undefined)).toBeNull();

  expect(useTerms.getState().agreed).toEqual({ terms: '2099-01-01', privacy: '2099-01-02' });
  expect(useTerms.getState().latest).toEqual(NEWER);
  expect(gateNow()).toBe('none');
});

it("saves the callsign given as the device's, as Save on the callsign sheet does", () => {
  expect(skipFirstRun(null, 'viper 2')).toBeNull();

  expect(useProfile.getState()).toMatchObject({ callsign: 'VIPER 2', callsignPrompted: true, landingSeen: true });
});

it('says so for a callsign that is not valid, and records nothing', () => {
  expect(skipFirstRun(null, '!!')).toMatch(/callsign/i);

  expect(useTerms.getState().agreed).toBeNull();
  expect(useProfile.getState()).toMatchObject(DEFAULT_PROFILE);
});
