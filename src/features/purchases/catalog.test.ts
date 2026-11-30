import { arrange, sold } from './catalog';

const pkg = (identifier: string, priceString = '$1') => ({ identifier, product: { identifier, priceString } });

describe('sold', () => {
  it('reads App Store and Google Play subscriptions', () => {
    expect(sold('rtap.squad.monthly')).toEqual({ kind: 'subscription', plan: 'squad', period: 'monthly' });
    expect(sold('rtap.battalion.annual')).toEqual({ kind: 'subscription', plan: 'battalion', period: 'annual' });
    expect(sold('rtap.platoon:annual')).toEqual({ kind: 'subscription', plan: 'platoon', period: 'annual' });
  });

  it('reads Op Passes', () => {
    expect(sold('rtap.pass.company')).toEqual({ kind: 'op_pass', plan: 'company' });
  });

  it('leaves out what it does not know', () => {
    for (const id of ['rtap.squad', 'rtap.general.monthly', 'rtap.squad.weekly', 'rtap.pass.general', 'other.squad.monthly', 'rtap.squad.monthly.x']) {
      expect(sold(id)).toBeNull();
    }
  });
});

it('arranges an offering by tier and period, passes by tier', () => {
  const offers = arrange([
    pkg('rtap.pass.company', '$29.99'),
    pkg('rtap.squad.monthly', '$4.99'),
    pkg('rtap.squad.annual', '$49.99'),
    pkg('rtap.pass.squad', '$4.99'),
    pkg('something.else'),
  ]);
  expect(offers.subscriptions.squad?.monthly?.price).toBe('$4.99');
  expect(offers.subscriptions.squad?.annual?.price).toBe('$49.99');
  expect(offers.subscriptions.platoon).toBeUndefined();
  expect(offers.passes.map((p) => p.sold.plan)).toEqual(['squad', 'company']);
});
