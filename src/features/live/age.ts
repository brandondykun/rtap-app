import { useSyncExternalStore } from 'react';

/** How often teammates' ages are worked out again. */
export const AGE_TICK_MS = 10_000;

/** How long ago a teammate's position was received: "12 s ago", "5 min ago", "2 h ago" (each rounded down). */
export function formatAge(ms: number): string {
  const s = Math.floor(ms / 1000);
  if (s < 60) return `${s} s ago`;
  const min = Math.floor(s / 60);
  if (min < 60) return `${min} min ago`;
  return `${Math.floor(min / 60)} h ago`;
}

// One clock for every age shown (the map's markers, the Team menu), so they never disagree on who is stale or how long
// ago: one timer while anything shows an age, and every subscriber reads the same `now`.
let now: number | null = null;
let timer: ReturnType<typeof setInterval> | null = null;
const listeners = new Set<() => void>();

function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  if (timer === null) {
    timer = setInterval(() => {
      now = Date.now();
      for (const l of listeners) l();
    }, AGE_TICK_MS);
  }
  return () => {
    listeners.delete(listener);
    if (listeners.size > 0 || timer === null) return;
    clearInterval(timer);
    timer = null;
    // Read afresh by whatever shows an age next.
    now = null;
  };
}

function getNow(): number {
  // Taken once while nothing is subscribed, then held until the next tick, so every reader between ticks agrees.
  if (now === null) now = Date.now();
  return now;
}

/**
 * The time ages are worked out from: the same for every caller, moving on every AGE_TICK_MS. Between ticks it lags the
 * clock, so a position received since the last tick has an age of 0 (callers clamp) until the next one.
 */
export function useAgeNow(): number {
  return useSyncExternalStore(subscribe, getNow);
}
