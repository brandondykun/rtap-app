const MINUTE = 60_000;
const HOUR = 60 * MINUTE;
const DAY = 24 * HOUR;

/** "5 min ago", or "{verb} 5 min ago" with a verb; dates older than a week show as YYYY-MM-DD (UTC). */
export function formatAgo(verb: string | null, ts: number, now: number): string {
  const diff = Math.max(0, now - ts);
  const when =
    diff < MINUTE ? 'just now'
    : diff < HOUR ? `${Math.floor(diff / MINUTE)} min ago`
    : diff < DAY ? `${Math.floor(diff / HOUR)} h ago`
    : diff < 7 * DAY ? `${Math.floor(diff / DAY)} d ago`
    : new Date(ts).toISOString().slice(0, 10);
  return verb ? `${verb} ${when}` : when;
}

/** How long something has gone on: "under a minute", "12 m", "1 h 12 m", "2 d 3 h". */
export function formatDuration(ms: number): string {
  const d = Math.max(0, ms);
  if (d < MINUTE) return 'under a minute';
  if (d < HOUR) return `${Math.floor(d / MINUTE)} m`;
  if (d < DAY) {
    const m = Math.floor((d % HOUR) / MINUTE);
    return m === 0 ? `${Math.floor(d / HOUR)} h` : `${Math.floor(d / HOUR)} h ${m} m`;
  }
  const h = Math.floor((d % DAY) / HOUR);
  return h === 0 ? `${Math.floor(d / DAY)} d` : `${Math.floor(d / DAY)} d ${h} h`;
}

/** When a mission was last opened, for its card: "22 min ago" (or "Never opened"). */
export function formatLastOpened(ts: number | null, now: number): string {
  return ts === null ? 'Never opened' : formatAgo(null, ts, now);
}

/** When the mission last changed (every change is saved at once): "Saved 2 min ago". */
export function formatLastSaved(ts: number, now: number): string {
  return formatAgo('Saved', ts, now);
}

const plural = (n: number, one: string) => `${n} ${n === 1 ? one : `${one}s`}`;

/** "2 units · 1 point · 0 lines · 3 polygons" (row) or, with ' and ', "2 units, 1 point, 0 lines and 3 polygons" (sentence). */
export function formatCategoryCounts(c: { units: number; points: number; lines: number; polygons: number }, joiner = ' · '): string {
  const parts = [plural(c.units, 'unit'), plural(c.points, 'point'), plural(c.lines, 'line'), plural(c.polygons, 'polygon')];
  return joiner === ' and ' ? `${parts.slice(0, -1).join(', ')} and ${parts[parts.length - 1]}` : parts.join(joiner);
}

/** A callsign's initials for its avatar: the first letters of its first two words ("WHITE RABBIT" → "WR"), or the first two characters of one word. */
export function initials(callsign: string): string {
  const words = callsign.trim().toUpperCase().split(/\s+/).filter(Boolean);
  if (words.length === 0) return '';
  return words.length === 1 ? words[0].slice(0, 2) : `${words[0][0]}${words[1][0]}`;
}
