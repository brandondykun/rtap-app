/**
 * What RTAP's QR codes carry: a person's public ID (`rtap:u1:<public_id>`, to invite them) or a mission's join code
 * (`rtap:j1:<join_code>`, to request to join; the same code can be typed, see `displayJoinCode`). Versioned and typed, so the scanner tells them apart and ignores the rest.
 */

import { NOT_AN_RTAP_CODE, WRONG_KIND_MISSION, WRONG_KIND_PERSON } from './messages';

export type ScannedCode = { kind: 'person'; publicId: string } | { kind: 'mission'; code: string } | { kind: 'unknown' };

const PERSON_PREFIX = 'rtap:u1:';
const MISSION_PREFIX = 'rtap:j1:';

/** A public ID as the server makes it: XXXX-XXXX, from an alphabet without 0, 1, I, L, O. */
const PUBLIC_ID = /^[2-9A-HJKMNP-Z]{4}-[2-9A-HJKMNP-Z]{4}$/;
/** A join code as the server makes it: 8 characters from the public ID's alphabet (no 0, 1, I, L, O, U), stored without its dash. */
const JOIN_CODE = /^[2-9A-HJKMNP-TV-Z]{8}$/;

/** A join code as typed or scanned, as the server stores it: capitals, no dash or spaces. */
export const normalizeJoinCode = (text: string): string => text.toUpperCase().replace(/[^A-Z0-9]/g, '');

/** Whether a typed code (any case, with or without its dash) has a join code's shape. */
export const isJoinCode = (text: string): boolean => JOIN_CODE.test(normalizeJoinCode(text));

/** A join code to read or type: K7MQ-4XRT. */
export const displayJoinCode = (code: string): string => {
  const c = normalizeJoinCode(code);
  return c.length === 8 ? `${c.slice(0, 4)}-${c.slice(4)}` : c;
};

/** The text of a person's QR code. */
export const formatPersonCode = (publicId: string): string => `${PERSON_PREFIX}${publicId}`;

/** The text of a mission's QR code. */
export const formatMissionCode = (code: string): string => `${MISSION_PREFIX}${code}`;

/** What a scanned text is: a person's code, a mission's code, or anything else (`unknown`). */
export function parseCode(text: string): ScannedCode {
  const value = text.trim();
  if (value.startsWith(PERSON_PREFIX)) {
    const publicId = value.slice(PERSON_PREFIX.length);
    if (PUBLIC_ID.test(publicId)) return { kind: 'person', publicId };
  }
  if (value.startsWith(MISSION_PREFIX)) {
    const code = normalizeJoinCode(value.slice(MISSION_PREFIX.length));
    if (JOIN_CODE.test(code)) return { kind: 'mission', code };
  }
  return { kind: 'unknown' };
}

export { NOT_AN_RTAP_CODE, WRONG_KIND_MISSION, WRONG_KIND_PERSON } from './messages';

/** Why a scan opened for `want` can't use what it read, or null when it can. */
export function scanMessage(want: 'person' | 'mission', scanned: ScannedCode): string | null {
  if (scanned.kind === want) return null;
  if (scanned.kind === 'unknown') return NOT_AN_RTAP_CODE;
  return scanned.kind === 'mission' ? WRONG_KIND_MISSION : WRONG_KIND_PERSON;
}
