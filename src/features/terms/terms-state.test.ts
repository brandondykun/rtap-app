import { currentDocs, deviceBehind, gateFor, type LegalDoc, type LegalPair } from './terms-state';

const doc = (kind: 'terms' | 'privacy', version: string): LegalDoc => ({ kind, version, title: kind, body: 'x' });
const pair = (t: string, p: string): LegalPair => ({ terms: doc('terms', t), privacy: doc('privacy', p) });

describe('currentDocs', () => {
  it('is null with nothing', () => expect(currentDocs(null, null)).toBeNull());
  it('uses whichever exists', () => {
    expect(currentDocs(pair('2026-01-01', '2026-01-01'), null)).toEqual(pair('2026-01-01', '2026-01-01'));
    expect(currentDocs(null, pair('2026-01-01', '2026-01-01'))).toEqual(pair('2026-01-01', '2026-01-01'));
  });
  it('takes the newer per kind', () => {
    const r = currentDocs(pair('2026-03-01', '2026-01-01'), pair('2026-02-01', '2026-05-01'));
    expect(r?.terms.version).toBe('2026-03-01');
    expect(r?.privacy.version).toBe('2026-05-01');
  });
  it('a stale fetched copy never beats a newer build', () => {
    expect(currentDocs(pair('2026-01-01', '2026-01-01'), pair('2026-06-01', '2026-06-01'))).toEqual(pair('2026-06-01', '2026-06-01'));
  });
});

describe('deviceBehind', () => {
  const cur = pair('2026-02-01', '2026-02-01');
  it('is false with no current docs', () => expect(deviceBehind(null, null)).toBe(false));
  it('is true with no agreement', () => expect(deviceBehind(null, cur)).toBe(true));
  it('is false when up to date', () => expect(deviceBehind({ terms: '2026-02-01', privacy: '2026-02-01' }, cur)).toBe(false));
  it('is true when either is older', () => {
    expect(deviceBehind({ terms: '2026-01-01', privacy: '2026-02-01' }, cur)).toBe(true);
    expect(deviceBehind({ terms: '2026-02-01', privacy: '2026-01-01' }, cur)).toBe(true);
  });
});

describe('gateFor', () => {
  const cur = pair('2026-02-01', '2026-02-01');
  const ok = { terms: '2026-02-01', privacy: '2026-02-01' };
  const old = { terms: '2026-01-01', privacy: '2026-01-01' };
  it('none without current docs, even with no agreement', () =>
    expect(gateFor({ agreed: null, current: null, accountNeedsTerms: true })).toBe('none'));
  it('first when never agreed', () => expect(gateFor({ agreed: null, current: cur, accountNeedsTerms: false })).toBe('first'));
  it('updated when the device is behind', () => expect(gateFor({ agreed: old, current: cur, accountNeedsTerms: false })).toBe('updated'));
  it('updated when both account and device are behind', () =>
    expect(gateFor({ agreed: old, current: cur, accountNeedsTerms: true })).toBe('updated'));
  it('account when only the account is behind', () => expect(gateFor({ agreed: ok, current: cur, accountNeedsTerms: true })).toBe('account'));
  it('none when all current', () => expect(gateFor({ agreed: ok, current: cur, accountNeedsTerms: false })).toBe('none'));
});
