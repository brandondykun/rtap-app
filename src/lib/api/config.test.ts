import { getLiveUrl, getApiUrl } from './config';

describe('getLiveUrl', () => {
  it('reads the live server URL, trimmed and without a trailing slash', () => {
    expect(getLiveUrl(' http://192.168.1.5:8082/ ')).toBe('http://192.168.1.5:8082');
  });

  it('returns null when blank or unset, so the API URL is used', () => {
    expect(getLiveUrl('  ')).toBeNull();
    expect(getLiveUrl(undefined)).toBeNull();
  });
});

describe('getApiUrl', () => {
  const original = process.env.EXPO_PUBLIC_API_URL;

  afterEach(() => {
    if (original === undefined) delete process.env.EXPO_PUBLIC_API_URL;
    else process.env.EXPO_PUBLIC_API_URL = original;
  });

  it('drops the trailing slash', () => {
    expect(getApiUrl('http://192.168.1.20:8080/')).toBe('http://192.168.1.20:8080');
  });

  it('returns null when blank', () => {
    expect(getApiUrl('  ')).toBeNull();
  });

  it('returns null when the env var is unset', () => {
    delete process.env.EXPO_PUBLIC_API_URL;
    expect(getApiUrl()).toBeNull();
    expect(getApiUrl(undefined)).toBeNull();
  });

  it('reads the env var when called with no argument', () => {
    process.env.EXPO_PUBLIC_API_URL = ' http://10.0.2.2:8080/ ';
    expect(getApiUrl()).toBe('http://10.0.2.2:8080');
  });
});
