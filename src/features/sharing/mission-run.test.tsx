import { act, renderHook } from '@testing-library/react-native';
import { firstValueFrom } from 'rxjs';

import { makeTestContext } from '@/lib/db/test-database';

import { NOT_STARTED, observeMissionRun, parseServerTime, runState, seatsAt, useNowAcross } from './mission-run';

const NOW = Date.parse('2026-11-30T12:00:00Z');
const HOUR = 3_600_000;

describe('parseServerTime', () => {
  it.each<[string, string | null, number | null]>([
    ['ISO with microseconds, as PowerSync sends Postgres times', '2026-11-30T12:00:00.123456Z', NOW + 123],
    ['a space for the T', '2026-11-30 12:00:00.123456Z', NOW + 123],
    ['an offset', '2026-11-30T12:00:00+00:00', NOW],
    ['no zone (UTC)', '2026-11-30T12:00:00', NOW],
    ['nothing', null, null],
    ['not a time', 'soon', null],
  ])('%s', (_, text, expected) => {
    expect(parseServerTime(text)).toBe(expected);
  });
});

describe('runState', () => {
  it.each<[string, { startedAt: number | null; endedAt: number | null; runsUntil: number | null }, string]>([
    ['never started', NOT_STARTED, 'not_started'],
    ['started, before runs_until', { startedAt: NOW - HOUR, endedAt: null, runsUntil: NOW + HOUR }, 'running'],
    ['at runs_until', { startedAt: NOW - HOUR, endedAt: null, runsUntil: NOW }, 'stopped'],
    ['ended', { startedAt: NOW - HOUR, endedAt: NOW - 1, runsUntil: NOW + HOUR }, 'ended'],
  ])('%s', (_, run, expected) => {
    expect(runState(run, NOW)).toBe(expected);
  });
});

it('observeMissionRun reads the synced fields and the creation time, and a mission not there never started', async () => {
  const { db } = makeTestContext({ synced: true });
  await db.execute('INSERT INTO missions (id, name, created_at, started_at, runs_until, location_stopped_at) VALUES (?, ?, ?, ?, ?, ?)', ['m1', 'Op', NOW - 2 * HOUR, '2026-11-30T11:00:00Z', '2026-12-01 12:00:00.5Z', '2026-11-30T11:30:00Z']);
  expect(await firstValueFrom(observeMissionRun(db, 'm1'))).toEqual({ startedAt: NOW - HOUR, endedAt: null, runsUntil: NOW + 24 * HOUR + 500, locationStoppedAt: NOW - HOUR / 2, createdAt: NOW - 2 * HOUR, planSeats: null, passSeats: null, passUntil: null });
  expect(await firstValueFrom(observeMissionRun(db, 'other'))).toEqual(NOT_STARTED);
});

it('useNowAcross moves on by itself at the next boundary ahead, and not before', async () => {
  jest.useFakeTimers();
  try {
    const start = Date.now();
    const { result } = await renderHook(() => useNowAcross([start + 1000, null, start - 5]));
    expect(result.current).toBe(start);
    await act(async () => jest.advanceTimersByTime(500));
    expect(result.current).toBe(start);
    await act(async () => jest.advanceTimersByTime(600));
    expect(result.current).toBeGreaterThanOrEqual(start + 1000);
  } finally {
    jest.useRealTimers();
  }
});

describe('seatsAt', () => {
  const run = { startedAt: NOW - HOUR, endedAt: null, runsUntil: NOW + HOUR, locationStoppedAt: null };
  it("is the larger of the plan's seats and the pass's while the pass lasts", () => {
    expect(seatsAt({ ...run, planSeats: 9, passSeats: 30, passUntil: NOW + 1 }, NOW)).toBe(30);
    expect(seatsAt({ ...run, planSeats: 9, passSeats: 30, passUntil: NOW }, NOW)).toBe(9);
    expect(seatsAt({ ...run, planSeats: null, passSeats: 30, passUntil: NOW + 1 }, NOW)).toBe(30);
    expect(seatsAt({ ...run, planSeats: 120, passSeats: 30, passUntil: NOW + 1 }, NOW)).toBe(120);
  });
  it('is null when nothing gives it seats', () => {
    expect(seatsAt(run, NOW)).toBeNull();
    expect(seatsAt({ ...run, planSeats: null, passSeats: 30, passUntil: NOW - 1 }, NOW)).toBeNull();
  });
});
