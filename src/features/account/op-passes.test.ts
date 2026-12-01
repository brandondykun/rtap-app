import type { components } from '@/lib/api/schema';

import { currentPasses, passText } from './op-passes';

type OpPass = components['schemas']['OpPass'];
const NOW = new Date(2026, 11, 1, 12, 0).getTime();
const pass = (id: string, over: Partial<OpPass> = {}): OpPass => ({
  id,
  plan: 'platoon',
  source: 'app_store',
  created_at: new Date(2026, 10, 30, 9, 0).toISOString(),
  seats: 30,
  mission: null,
  expires_at: null,
  ...over,
});
const at = (d: number, h = 12) => new Date(2026, 11, d, h, 0).toISOString();

it('says an unused pass is not used yet, and when it was bought', () => {
  expect(passText(pass('a'), null)).toEqual({ title: 'Platoon Op Pass', detail: 'Not used yet. Bought 30 Nov 2026, 09:00' });
});

it('says which mission a pass is in use on and when it expires', () => {
  expect(passText(pass('a', { mission: 'm', expires_at: at(3, 14) }), 'Op Viper').detail).toBe('In use on Op Viper. Expires 3 Dec 2026, 14:00');
  expect(passText(pass('a', { mission: 'm', expires_at: at(3, 14) }), null).detail).toBe('In use on a mission not on this device. Expires 3 Dec 2026, 14:00');
});

it('lists the ones in use (soonest to expire first), then unused (newest first), and leaves out used-up and refunded ones', () => {
  const passes = [
    pass('old-unused', { created_at: at(1, 8) }),
    pass('late', { mission: 'm', expires_at: at(4) }),
    pass('used', { mission: 'm', expires_at: at(1, 11) }),
    pass('new-unused', { created_at: at(1, 10) }),
    pass('refunded', { expires_at: at(1, 11) }),
    pass('soon', { mission: 'm', expires_at: at(2) }),
  ];
  expect(currentPasses(passes, NOW).map((p) => p.id)).toEqual(['soon', 'late', 'new-unused', 'old-unused']);
});
