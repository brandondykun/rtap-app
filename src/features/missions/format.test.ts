import { formatCategoryCounts, formatLastOpened, formatLastSaved, initials } from './format';

const NOW = Date.UTC(2026, 9, 12, 12, 0, 0);
const MIN = 60_000;

describe('formatLastOpened', () => {
  it.each([
    [null, 'Never opened'],
    [NOW - 30_000, 'just now'],
    [NOW + 5 * MIN, 'just now'], // clock skew: future timestamps never go negative
    [NOW - 5 * MIN, '5 min ago'],
    [NOW - 3 * 60 * MIN, '3 h ago'],
    [NOW - 2 * 24 * 60 * MIN, '2 d ago'],
    [Date.UTC(2026, 8, 1, 8, 0, 0), '2026-09-01'],
  ])('%p → %p', (ts, expected) => {
    expect(formatLastOpened(ts, NOW)).toBe(expected);
  });
});

describe('formatLastSaved', () => {
  it.each([
    [NOW - 30_000, 'Saved just now'],
    [NOW - 2 * MIN, 'Saved 2 min ago'],
    [NOW - 3 * 60 * MIN, 'Saved 3 h ago'],
    [Date.UTC(2026, 8, 1, 8, 0, 0), 'Saved 2026-09-01'],
  ])('%p → %p', (ts, expected) => {
    expect(formatLastSaved(ts, NOW)).toBe(expected);
  });
});

describe('formatCategoryCounts', () => {
  it('names both parts with singular and plural', () => {
    expect(formatCategoryCounts({ units: 2, points: 1, lines: 0, polygons: 3 })).toBe('2 units · 1 point · 0 lines · 3 polygons');
    expect(formatCategoryCounts({ units: 2, points: 1, lines: 0, polygons: 3 }, ' and ')).toBe('2 units, 1 point, 0 lines and 3 polygons');
  });
});

describe('initials', () => {
  it.each([
    ['WHITE RABBIT', 'WR'],
    ['VIPER 1', 'V1'],
    ['hawk', 'HA'],
    ['  ', ''],
  ])('%p → %p', (callsign, expected) => {
    expect(initials(callsign)).toBe(expected);
  });
});
