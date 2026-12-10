import type { LocationObject } from 'expo-location';

import { inverse } from '@/lib/geo/measure/geodesic';
import { normalizeDeg } from '@/lib/geo/units/angle';

/**
 * What decides whether this device shares its location from the background: everything the open map knows. A
 * background position is only ever a continuation of the open map's live sharing, never a way to share without it.
 */
export type BackgroundInputs = {
  signedIn: boolean;
  /** The signed-in account's id; null signed out. */
  accountId: string | null;
  /** The mission whose map is open; null none. */
  missionId: string | null;
  role: 'owner' | 'member' | 'local' | null;
  running: boolean;
  /** Live locations are on for the account (the server's `live_locations`) and the open file syncs. */
  liveAvailable: boolean;
  /** The mission's location sharing switch is on (and no DELETE of this device's position there is still owed). */
  sharingOn: boolean;
  permission: 'always' | 'whenInUse' | 'denied';
  /** The mission's map is open (sheets and pages over it don't matter; another mission's map over it does). */
  mapOpen: boolean;
};

/**
 * True only when signed in, a member or the owner of a running mission with live locations available, its sharing
 * switch on, Always permission and its map open. Whether the app is in front doesn't matter: the updates start while it
 * is (Android only lets a foreground service start then) and carry on in the background, and the task only sends while
 * the app is in the background (the live socket sends while it's in front). Anything else stops the background task:
 * the mission stopping, sign-out, an account switch, the map closed or another mission's map opened, the switch off.
 */
export function shouldRunInBackground(i: BackgroundInputs): boolean {
  return (
    i.signedIn &&
    i.accountId !== null &&
    i.missionId !== null &&
    (i.role === 'owner' || i.role === 'member') &&
    i.running &&
    i.liveAvailable &&
    i.sharingOn &&
    i.permission === 'always' &&
    i.mapOpen
  );
}

/** A background send after moving this far since the last one... */
export const BACKGROUND_MOVE_M = 15;
/** ...or this long after it while still, so teammates don't see the position go stale. */
export const BACKGROUND_KEEPALIVE_MS = 45_000;
/** Never sooner than this after the last send (fast travel would otherwise post more than the server's one a second). */
export const BACKGROUND_MIN_INTERVAL_MS = 2000;

/** After a failed attempt (no connection, a server error, a rate limit), the next waits this long, not every batch. */
export const BACKGROUND_RETRY_MS = 15_000;

/** Where the last background position was sent from, and when (this device's clock). */
export type BackgroundSent = { lat: number; lon: number; sentAtMs: number };

/**
 * Whether to send `fix` now: never within 15 s of a failed attempt (`failedAtMs`); else always the first, then after
 * moving 15 m or 45 s after the last send, never within 2 s.
 */
export function shouldSendBackground(
  last: BackgroundSent | null,
  fix: { lat: number; lon: number },
  nowMs: number,
  failedAtMs: number | null = null,
): boolean {
  if (failedAtMs !== null && nowMs - failedAtMs < BACKGROUND_RETRY_MS) return false;
  if (!last) return true;
  const elapsed = nowMs - last.sentAtMs;
  if (elapsed < BACKGROUND_MIN_INTERVAL_MS) return false;
  if (elapsed >= BACKGROUND_KEEPALIVE_MS) return true;
  return inverse(last, fix).distanceM >= BACKGROUND_MOVE_M;
}

/** Below this speed (m/s) a fix's heading is noise: the device isn't going anywhere. */
const HEADING_MIN_SPEED = 0.5;

/** A position as the server takes it, from a background fix: the heading only while moving, the fix's own time. */
export type BackgroundFix = { lat: number; lon: number; heading: number | null; accuracy: number; at: number };

export function backgroundFix({ coords, timestamp }: Pick<LocationObject, 'coords' | 'timestamp'>): BackgroundFix {
  const moving = coords.speed !== null && coords.speed > HEADING_MIN_SPEED;
  const heading = moving && coords.heading !== null && coords.heading >= 0 ? normalizeDeg(coords.heading) : null;
  return { lat: coords.latitude, lon: coords.longitude, heading, accuracy: Math.max(0, coords.accuracy ?? 0), at: Math.round(timestamp) };
}
