import { getApiUrl } from './config';

describe('getApiUrl', () => {
  it('drops the trailing slash', () => {
    expect(getApiUrl('http://192.168.1.20:8080/')).toBe('http://192.168.1.20:8080');
  });

  it('returns null when blank', () => {
    expect(getApiUrl('  ')).toBeNull();
  });

  it('returns null when unset', () => {
    expect(getApiUrl(undefined)).toBeNull();
  });
});
