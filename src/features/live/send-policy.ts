import { inverse } from '@/lib/geo/measure/geodesic';
import { normalizeDeg } from '@/lib/geo/units/angle';

/** Never sooner than this after the last position sent. */
export const MIN_INTERVAL_MS = 2000;
/** Sooner than the keepalive only after moving this far... */
export const MIN_MOVE_M = 5;
/** ...or turning this much. */
export const MIN_TURN_DEG = 10;
/** Sent at least this often while still, so teammates don't see the position go stale. */
export const KEEPALIVE_MS = 15_000;

/** A fix as the live socket sends it: `at` is the fix time (ms since epoch), heading in true degrees or null. */
export type LiveFix = { lat: number; lon: number; heading: number | null; at: number };

/** The last fix sent, and when (this phone's clock). */
export type SentFix = LiveFix & { sentAtMs: number };

/** The smallest angle between two headings, 0–180°. */
export function headingChangeDeg(a: number, b: number): number {
  const d = normalizeDeg(b - a);
  return d > 180 ? 360 - d : d;
}

/**
 * Whether to send `next` now: always the first; never within 2 s of the last; after that when moved 5 m or more or
 * turned 10° or more, and at least every 15 s while still. A heading missing on either side counts as no turn.
 */
export function shouldSend(last: SentFix | null, next: LiveFix, nowMs: number): boolean {
  if (!last) return true;
  const elapsed = nowMs - last.sentAtMs;
  if (elapsed < MIN_INTERVAL_MS) return false;
  if (elapsed >= KEEPALIVE_MS) return true;
  if (inverse(last, next).distanceM >= MIN_MOVE_M) return true;
  return last.heading !== null && next.heading !== null && headingChangeDeg(last.heading, next.heading) >= MIN_TURN_DEG;
}
