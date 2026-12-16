/** Zone, latitude band, 100 km square, then up to two 1–5 digit easting/northing groups. Over-matching is fine here. */
const MGRS = /\b\d{1,2}\s?[C-HJ-NP-X]\s?[A-HJ-NP-Z]{2}(?:\s?\d{1,10})?(?:\s\d{1,5})?\b/gi;
/** Four or more decimals is ~11 m or finer: a position, not a duration or version. */
const DECIMAL_COORD = /-?\b\d{1,3}\.\d{4,}\b/g;

/** Strips anything that looks like a grid or a lat/long from text bound for crash reports. */
export function redactLocation(text: string): string {
  return text.replace(MGRS, '[grid]').replace(DECIMAL_COORD, '[coord]');
}

const UUID = /\b[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\b/gi;
/** Public IDs in a path (looked up, or a member removed). They can be all letters, so they're found by place. */
const PUBLIC_ID_SEGMENT = /\/(lookup|members)\/[^/?#\s]+/g;
/** A query string or fragment, up to the end of the address. */
const QUERY = /[?#][^\s]*/g;

/** Strips ids (missions, invites, requests, public IDs) and query strings from an address bound for performance data. */
export function redactUrlIds(text: string): string {
  return text.replace(QUERY, '').replace(UUID, '[id]').replace(PUBLIC_ID_SEGMENT, '/$1/[id]');
}
