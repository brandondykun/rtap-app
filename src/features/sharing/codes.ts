/**
 * What RTAP's QR codes carry: a person's public ID (`rtap:u1:<public_id>`, to invite them) or a mission's join code
 * (`rtap:j1:<join_code>`, to request to join). Versioned and typed, so the scanner tells them apart and ignores the rest.
 */

export type ScannedCode = { kind: 'person'; publicId: string } | { kind: 'mission'; code: string } | { kind: 'unknown' };

const PERSON_PREFIX = 'rtap:u1:';
const MISSION_PREFIX = 'rtap:j1:';

/** A public ID as the server makes it: XXXX-XXXX, from an alphabet without 0, 1, I, L, O. */
const PUBLIC_ID = /^[2-9A-HJKMNP-Z]{4}-[2-9A-HJKMNP-Z]{4}$/;
/** A join code: URL-safe base64 (`secrets.token_urlsafe(16)` is 22 characters), length bounded. */
const JOIN_CODE = /^[A-Za-z0-9_-]{16,64}$/;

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
    const code = value.slice(MISSION_PREFIX.length);
    if (JOIN_CODE.test(code)) return { kind: 'mission', code };
  }
  return { kind: 'unknown' };
}

export const WRONG_KIND_MISSION = "That's a mission code. Scan a person's code to invite them.";
export const WRONG_KIND_PERSON = "That's a person's code. Scan a mission's code to request to join.";
export const NOT_AN_RTAP_CODE = "That isn't an RTAP code.";

/** Why a scan opened for `want` can't use what it read, or null when it can. */
export function scanMessage(want: 'person' | 'mission', scanned: ScannedCode): string | null {
  if (scanned.kind === want) return null;
  if (scanned.kind === 'unknown') return NOT_AN_RTAP_CODE;
  return scanned.kind === 'mission' ? WRONG_KIND_MISSION : WRONG_KIND_PERSON;
}
