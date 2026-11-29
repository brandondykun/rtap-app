import { formatAge } from './age';

describe('formatAge', () => {
  it('counts seconds under a minute', () => {
    expect(formatAge(0)).toBe('0 s ago');
    expect(formatAge(59_999)).toBe('59 s ago');
  });
  it('counts minutes under an hour', () => {
    expect(formatAge(60_000)).toBe('1 min ago');
    expect(formatAge(3_599_999)).toBe('59 min ago');
  });
  it('counts hours after that', () => {
    expect(formatAge(3_600_000)).toBe('1 h ago');
    expect(formatAge(7_300_000)).toBe('2 h ago');
  });
});
