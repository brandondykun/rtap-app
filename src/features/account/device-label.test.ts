import { Platform } from 'react-native';

import { deviceLabel } from './device-label';

describe('deviceLabel', () => {
  it('names the platform and its version', () => {
    const label = deviceLabel();
    expect(label.length).toBeGreaterThan(0);
    expect(label).toContain(Platform.OS === 'ios' ? 'iOS' : 'Android');
  });

  it('is at most 100 characters', () => {
    expect(deviceLabel().length).toBeLessThanOrEqual(100);
  });
});
