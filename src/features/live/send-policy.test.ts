import { destination } from '@/lib/geo/measure/geodesic';

import { headingChangeDeg, shouldSend, type SentFix } from './send-policy';

const START = { lat: 45, lon: -75 };
const T0 = 1_000_000;
const last: SentFix = { ...START, heading: 90, at: T0, sentAtMs: T0 };

/** A fix `meters` due north of the last one, with the last one's heading unless given. */
const moved = (meters: number, heading: number | null = 90) => ({ ...destination(START, 0, meters), heading, at: T0 + 5000 });

describe('shouldSend', () => {
  it.each([
    ['the first fix', null, moved(0), T0],
    ['2 s and 5 m', last, moved(5), T0 + 2000],
    ['2 s and a 10° turn', last, moved(0, 100), T0 + 2000],
    ['15 s while still', last, moved(0), T0 + 15_000],
  ])('sends %s', (_name, previous, next, now) => {
    expect(shouldSend(previous, next, now)).toBe(true);
  });

  it.each([
    ['1999 ms after the last, even far away', last, moved(500, 270), T0 + 1999],
    ['2 s and 4 m', last, moved(4), T0 + 2000],
    ['2 s and a 9° turn', last, moved(0, 99), T0 + 2000],
    ['14.9 s while still', last, moved(0), T0 + 14_999],
  ])('holds %s', (_name, previous, next, now) => {
    expect(shouldSend(previous, next, now)).toBe(false);
  });

  it('counts a heading that appears or disappears as no turn', () => {
    expect(shouldSend({ ...last, heading: null }, moved(0, 200), T0 + 2000)).toBe(false);
    expect(shouldSend(last, moved(0, null), T0 + 2000)).toBe(false);
  });

  it('measures a turn across north the short way', () => {
    expect(shouldSend({ ...last, heading: 355 }, moved(0, 5), T0 + 2000)).toBe(true);
    expect(shouldSend({ ...last, heading: 358 }, moved(0, 2), T0 + 2000)).toBe(false);
  });
});

describe('headingChangeDeg', () => {
  it.each([
    [10, 20, 10],
    [350, 10, 20],
    [10, 350, 20],
    [0, 180, 180],
    [90, 450, 0],
  ])('%d° to %d° is %d°', (a, b, change) => {
    expect(headingChangeDeg(a, b)).toBeCloseTo(change);
  });
});
