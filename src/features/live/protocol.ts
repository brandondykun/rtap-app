/**
 * The live socket's messages and close codes, mirroring the server's `api/live/protocol.py`. These are not in the
 * OpenAPI schema (a websocket isn't REST), so they are written here and must follow that file exactly.
 */

/** One person's shown position as the server sends it. `ageMs` is the server's now minus when it received the fix. */
export type ServerMember = {
  publicId: string;
  lat: number;
  lon: number;
  /** True degrees, or null when that device had no heading. */
  heading: number | null;
  /** Meters. */
  accuracy: number;
  ageMs: number;
  /** `background` when it came from the other device's background task (the server sends `live` when absent). */
  source: 'live' | 'background';
};

export type ServerMessage =
  | { type: 'snapshot'; members: ServerMember[] }
  | ({ type: 'position' } & ServerMember)
  | { type: 'gone'; publicId: string }
  /** The owner stopped everyone's location sharing at `at` (ISO text, the mission's `location_stopped_at`). */
  | { type: 'location_stopped'; at: string };

export type ClientMessage =
  | { type: 'auth'; token: string }
  /** `at` is the fix time, int ms since epoch. */
  | { type: 'position'; lat: number; lon: number; heading: number | null; accuracy: number; at: number; source: 'live'; ackStop: string | null }
  | { type: 'stop' };

/** The close code for each reason the server closes with; the reason string is sent as the close reason. */
export const CLOSE_CODES = {
  token_invalid: 4001,
  session_revoked: 4002,
  not_a_member: 4003,
  subscription_required: 4004,
  live_unavailable: 4005,
  auth_timeout: 4006,
  bad_message: 4007,
  /** The mission isn't running (its host ended it, it went idle, or the host's plan lapsed). */
  mission_not_running: 4008,
  /** The account is behind on the Terms. */
  terms_needed: 4009,
  internal_error: 1011,
} as const;

export type CloseReason = keyof typeof CLOSE_CODES;

const REASON_BY_CODE = new Map<number, CloseReason>(
  (Object.entries(CLOSE_CODES) as [CloseReason, number][]).map(([reason, code]) => [code, reason]),
);

/** The protocol reason for a close code, or null for a close the protocol doesn't name (a drop, 1000, 1006). */
export function closeReasonOf(code: number): CloseReason | null {
  return REASON_BY_CODE.get(code) ?? null;
}

/** The socket URL for a mission: `http`→`ws`, `https`→`wss`. */
export function liveUrl(apiUrl: string, missionId: string): string {
  const base = apiUrl.replace(/\/+$/, '').replace(/^http(s?):\/\//i, (_match, s: string) => `ws${s}://`);
  return `${base}/ws/v1/live/?mission=${encodeURIComponent(missionId)}`;
}

type Json = Record<string, unknown>;

const isFiniteNumber = (value: unknown): value is number => typeof value === 'number' && Number.isFinite(value);

function memberOf(data: Json): ServerMember | null {
  const { publicId, lat, lon, heading, accuracy, ageMs } = data;
  // Never fail a member (or a whole snapshot) over `source`: anything but `background` reads as live.
  const source = data.source === 'background' ? 'background' : 'live';
  if (typeof publicId !== 'string') return null;
  if (!isFiniteNumber(lat) || !isFiniteNumber(lon) || !isFiniteNumber(accuracy) || !isFiniteNumber(ageMs)) return null;
  if (heading !== null && !isFiniteNumber(heading)) return null;
  return { publicId, lat, lon, heading, accuracy, ageMs, source };
}

const isObject = (value: unknown): value is Json => typeof value === 'object' && value !== null && !Array.isArray(value);

/** Parses one text frame from the server; null when it isn't JSON, isn't a known message or a field is wrong. */
export function parseServerMessage(raw: string): ServerMessage | null {
  let data: unknown;
  try {
    data = JSON.parse(raw);
  } catch {
    return null;
  }
  if (!isObject(data)) return null;
  switch (data.type) {
    case 'snapshot': {
      if (!Array.isArray(data.members)) return null;
      const members: ServerMember[] = [];
      for (const item of data.members) {
        const parsed = isObject(item) ? memberOf(item) : null;
        if (!parsed) return null;
        members.push(parsed);
      }
      return { type: 'snapshot', members };
    }
    case 'position': {
      const parsed = memberOf(data);
      return parsed ? { type: 'position', ...parsed } : null;
    }
    case 'gone':
      return typeof data.publicId === 'string' ? { type: 'gone', publicId: data.publicId } : null;
    case 'location_stopped':
      return typeof data.at === 'string' ? { type: 'location_stopped', at: data.at } : null;
    default:
      return null;
  }
}
