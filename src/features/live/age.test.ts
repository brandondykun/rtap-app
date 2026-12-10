import { act, renderHook } from '@testing-library/react-native';

import { AGE_TICK_MS, formatAge, useAgeNow } from './age';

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

describe('useAgeNow', () => {
  const START = 5_000_000;
  beforeEach(() => jest.useFakeTimers({ now: START }));
  afterEach(() => jest.useRealTimers());

  it('gives every subscriber the same time, even one that starts between ticks', async () => {
    const first = await renderHook(() => useAgeNow());
    expect(first.result.current).toBe(START);
    await act(async () => jest.advanceTimersByTime(4_000));
    const second = await renderHook(() => useAgeNow());
    // Not 4 s later: the shared clock hasn't ticked yet.
    expect(second.result.current).toBe(START);
    await act(async () => jest.advanceTimersByTime(AGE_TICK_MS - 4_000));
    expect(first.result.current).toBe(START + AGE_TICK_MS);
    expect(second.result.current).toBe(START + AGE_TICK_MS);
    await first.unmount();
    await second.unmount();
  });

  it('runs one timer while subscribed and stops it once none remain', async () => {
    const started = jest.spyOn(global, 'setInterval');
    const stopped = jest.spyOn(global, 'clearInterval');
    const a = await renderHook(() => useAgeNow());
    const b = await renderHook(() => useAgeNow());
    const ticks = started.mock.calls.filter(([, ms]) => ms === AGE_TICK_MS);
    expect(ticks).toHaveLength(1);
    const id = started.mock.results[started.mock.calls.findIndex(([, ms]) => ms === AGE_TICK_MS)].value as unknown;
    await a.unmount();
    expect(stopped).not.toHaveBeenCalledWith(id);
    await b.unmount();
    expect(stopped).toHaveBeenCalledWith(id);
    started.mockRestore();
    stopped.mockRestore();
    // Read afresh after a pause, not the last tick's time.
    await act(async () => jest.advanceTimersByTime(25_000));
    const c = await renderHook(() => useAgeNow());
    expect(c.result.current).toBe(START + 25_000);
    await c.unmount();
  });
});
