import { ITEM_COPY } from '@/features/map-items/menus/item-menus';
import { itemCategory, type ItemCategory } from '@/features/symbology/categories';
import { affiliationOf, type Affiliation } from '@/features/symbology/presets';

export { HISTORY_DAYS } from './device-log';

/** Entries written close together by one person on one thing read as one row. */
export const GROUP_WINDOW_MS = 600_000;
/** How many rows a page of history holds. */
export const HISTORY_PAGE = 50;

/** What happened to a member of the mission (the server's `member` events). */
export const MEMBER_ACTIONS = ['joined', 'left', 'removed', 'force_removed', 'account_deleted', 'callsign_changed'] as const;
export type MemberAction = (typeof MEMBER_ACTIONS)[number];

export type HistoryEntry = {
  key: string;
  source: 'server' | 'queue' | 'device';
  self: boolean;
  callsign: string;
  missionId: string;
  subject: 'mission' | 'map_item' | 'overlay' | 'map_item_overlay' | 'member';
  subjectId: string;
  /** The member actions: a member's `subjectName` is their callsign at the time (a callsign change's old one). */
  action: 'created' | 'updated' | 'deleted' | MemberAction;
  fields: string[];
  values: Record<string, unknown>;
  subjectName: string;
  itemKind: string | null;
  sidc: string | null;
  at: number;
  /** A server event's id, in the order the server recorded them (not `at`'s): what's new is told by it. Absent otherwise. */
  seq?: number | null;
};

/**
 * A piece of a row's sentence and how it is drawn: `name` an item's name (mono, like its map label), `strong` the
 * mission's name, `overlay` an overlay's name (a tag), `old` the name a rename replaced (struck through).
 */
export type Segment = { text: string; style: 'plain' | 'name' | 'strong' | 'overlay' | 'old' };

export type HistoryRow = {
  key: string;
  actor: string;
  /** The actor is this phone's account ("You"). */
  self: boolean;
  /** The actor's callsign ('' when unknown, and on this phone's own rows from before they reached the server). */
  callsign: string;
  /** What happened, after the actor, as plain text (read out) and as styled pieces (drawn). */
  text: string;
  parts: Segment[];
  count: number;
  at: number;
  waiting: boolean;
  subject: HistoryEntry['subject'];
  subjectId: string;
  /** `item`: an item whose kind no source knows (a queued delete whose row and history are both gone). */
  category: ItemCategory | 'item' | 'overlay' | 'mission' | 'member';
  /** A unit's affiliation (its icon's color); null for anything else. */
  affiliation: Affiliation | null;
  /** The newest server event id among the row's entries by someone else: new in Activity when past what was seen. */
  newestSeq: number | null;
};

/** Someone else's server event's id; null for this account's own entries and anything not from the server. */
const othersSeq = (e: HistoryEntry): number | null => (!e.self && typeof e.seq === 'number' ? e.seq : null);

/** Newest first (ties by key); a first copy's server "added" events and device duplicates of server entries are hidden. */
export function mergeEntries(server: HistoryEntry[], queue: HistoryEntry[], device: HistoryEntry[]): HistoryEntry[] {
  const deviceCreated = new Set(device.filter((e) => e.action === 'created').map((e) => e.subjectId));
  const keptServer = server.filter((e) => !(e.self && e.action === 'created' && deviceCreated.has(e.subjectId)));
  const seen = new Set(keptServer.map((e) => `${e.subjectId}|${e.action}|${e.at}`));
  const keptDevice = device.filter((e) => !seen.has(`${e.subjectId}|${e.action}|${e.at}`));
  return [...keptServer, ...queue, ...keptDevice].sort((a, b) => b.at - a.at || (a.key < b.key ? -1 : a.key > b.key ? 1 : 0));
}

/** A callsign the server numbered on its own: the row is told by the old callsign, as the actor, since the new one is the shown. */
const isNumbered = (e: HistoryEntry): boolean => e.subject === 'member' && e.action === 'callsign_changed' && e.values.note === 'numbered' && e.subjectName.trim() !== '';

function actorOf(e: HistoryEntry): string {
  if (e.self) return 'You';
  return isNumbered(e) ? e.subjectName.trim() : e.callsign || 'Someone';
}

/** The item's category; `item` when no source knows its kind or symbol. */
function itemCategoryOf(e: HistoryEntry): ItemCategory | 'item' {
  if (e.itemKind === null && e.sidc === null) return 'item';
  return itemCategory({ kind: e.itemKind ?? '', sidc: e.sidc });
}

/** "a unit", "a line"; "an item" when its kind is unknown. */
function kindLabel(e: HistoryEntry): string {
  const category = itemCategoryOf(e);
  return category === 'item' ? 'an item' : `a ${ITEM_COPY[category].noun}`;
}

const plain = (text: string): Segment => ({ text, style: 'plain' });

/** An item's name, or its kind ("a unit") when it has none. */
function itemSegment(name: string, e: HistoryEntry): Segment {
  const n = name.trim();
  return n ? { text: n, style: 'name' } : plain(kindLabel(e));
}

function newName(e: HistoryEntry): string {
  const v = e.values.name;
  return typeof v === 'string' ? v : '';
}

/**
 * A rename's old name: an update's `subjectName` is the name from before the change. Empty when unknown, or when it
 * matches the new name (events recorded before the old name was kept stored the new one).
 */
function oldName(e: HistoryEntry): string {
  const old = e.subjectName.trim();
  return old && old !== newName(e) ? old : '';
}

/** "renamed <lead> ~~Alpha~~ to <Bravo>": the old name only when known. */
function renamed(lead: string, e: HistoryEntry, style: Segment['style']): Segment[] {
  const old = oldName(e);
  return [plain(`renamed${lead}`), ...(old ? [{ text: old, style: 'old' as const }] : []), plain('to'), { text: newName(e), style }];
}

type Described = { verb: string; parts: Segment[] };

/** A member event: the actor is who did it; a callsign shows in mono, as on the map. */
function memberParts(e: HistoryEntry): Described {
  const who: Segment = e.subjectName.trim() ? { text: e.subjectName.trim(), style: 'name' } : plain('a member');
  switch (e.action) {
    case 'joined':
      return { verb: 'joined', parts: [plain('joined the mission')] };
    case 'left':
      return { verb: 'left', parts: [plain('left the mission')] };
    case 'removed':
      return { verb: 'removed', parts: [plain('removed'), who] };
    case 'force_removed':
      return { verb: 'force removed', parts: [plain('force removed'), who, plain('from the mission')] };
    case 'account_deleted':
      return { verb: 'deleted account', parts: [plain('deleted their account and left the mission')] };
    case 'callsign_changed': {
      const to = typeof e.values.callsign === 'string' ? e.values.callsign : '';
      const old = e.subjectName.trim();
      if (isNumbered(e)) {
        return { verb: 'numbered callsign', parts: [plain(e.self ? 'are now' : 'is now'), { text: to, style: 'name' }, plain(`here: another member already goes by ${old}`)] };
      }
      return {
        verb: 'changed callsign',
        parts: [plain(old ? 'changed callsign from' : 'changed callsign'), ...(old ? [{ text: old, style: 'old' as const }] : []), plain('to'), { text: to, style: 'name' }],
      };
    }
    default:
      return { verb: 'changed', parts: [plain('changed'), who] };
  }
}

function describeParts(e: HistoryEntry): Described {
  const name = e.subjectName;
  if (e.subject === 'member') return memberParts(e);
  if (e.subject === 'mission') {
    if (e.action === 'created') return { verb: 'created', parts: [plain('created the mission')] };
    if (e.action === 'deleted') return { verb: 'deleted', parts: [plain('deleted the mission')] };
    if (e.fields.includes('name')) return { verb: 'renamed', parts: renamed(' the mission', e, 'strong') };
    return { verb: 'changed', parts: [plain('changed the mission')] };
  }
  if (e.subject === 'overlay') {
    const overlay: Segment = { text: name, style: 'overlay' };
    if (e.action === 'created') return { verb: 'added', parts: [plain('added the overlay'), overlay] };
    if (e.action === 'deleted') return { verb: 'deleted', parts: [plain('deleted the overlay'), overlay] };
    if (e.fields.includes('name')) return { verb: 'renamed', parts: renamed(' the overlay', e, 'overlay') };
    return { verb: 'changed', parts: [plain('changed the overlay'), overlay] };
  }
  if (e.subject === 'map_item_overlay') {
    const [itemPart, ...rest] = name.split(' → ');
    const overlayName = rest.join(' → ').trim();
    const overlay: Segment = overlayName ? { text: overlayName, style: 'overlay' } : plain('an overlay');
    const item = itemSegment(itemPart, e);
    if (e.action === 'deleted') return { verb: 'removed', parts: [plain('removed'), item, plain('from'), overlay] };
    if (e.action === 'created') return { verb: 'added', parts: [plain('added'), item, plain('to'), overlay] };
    return { verb: 'changed', parts: [plain('changed'), item, plain('in'), overlay] };
  }
  const item = itemSegment(name, e);
  if (e.action === 'created') return { verb: 'added', parts: [plain('added'), item] };
  if (e.action === 'deleted') return { verb: 'deleted', parts: [plain('deleted'), item] };
  if (e.fields.includes('geometry')) return { verb: 'moved', parts: [plain('moved'), item] };
  // "renamed Alpha to Bravo 2"; its kind when the old name is unknown: "renamed a unit to Bravo 2".
  if (e.fields.includes('name')) {
    const old = oldName(e);
    return { verb: 'renamed', parts: [plain('renamed'), old ? { text: old, style: 'old' } : plain(kindLabel(e)), plain('to'), { text: newName(e), style: 'name' }] };
  }
  if (e.fields.includes('notes')) return { verb: 'edited notes', parts: [plain('edited notes on'), item] };
  return { verb: 'changed', parts: [plain('changed'), item] };
}

/** The pieces as one plain sentence. */
export const sentence = (parts: readonly Segment[]): string => parts.map((p) => p.text).join(' ');

/** Who did what, as the sentence the Activity panel shows (and reads out). */
export function describe(e: HistoryEntry): { actor: string; text: string; parts: Segment[] } {
  const { parts } = describeParts(e);
  return { actor: actorOf(e), text: sentence(parts), parts };
}

function unitAffiliation(e: HistoryEntry): Affiliation | null {
  if (e.subject !== 'map_item' && e.subject !== 'map_item_overlay') return null;
  return itemCategoryOf(e) === 'unit' && e.sidc ? affiliationOf(e.sidc) : null;
}

function categoryOf(e: HistoryEntry): HistoryRow['category'] {
  if (e.subject === 'member') return 'member';
  if (e.subject === 'mission') return 'mission';
  if (e.subject === 'overlay') return 'overlay';
  return itemCategoryOf(e);
}

/** Entries must be newest first; a run of one change counts in `count`. Renames never group: each one shows the name it gave. */
export function groupRows(entries: HistoryEntry[]): HistoryRow[] {
  const rows: HistoryRow[] = [];
  let last: { entry: HistoryEntry; verb: string } | null = null;
  for (const e of entries) {
    const parts = describeParts(e);
    const actor = actorOf(e);
    const prev = rows[rows.length - 1];
    if (
      prev &&
      last &&
      prev.actor === actor &&
      prev.subjectId === e.subjectId &&
      last.verb === parts.verb &&
      parts.verb !== 'renamed' &&
      // Each says who and when on its own (a callsign change shows the callsign it gave).
      e.subject !== 'member' &&
      prev.waiting === (e.source === 'queue') &&
      last.entry.at - e.at <= GROUP_WINDOW_MS
    ) {
      prev.count += 1;
      const seq = othersSeq(e);
      if (seq !== null && (prev.newestSeq === null || seq > prev.newestSeq)) prev.newestSeq = seq;
      last = { entry: e, verb: parts.verb };
      continue;
    }
    rows.push({
      key: e.key,
      actor,
      self: e.self,
      callsign: e.callsign,
      text: sentence(parts.parts),
      parts: parts.parts,
      count: 1,
      at: e.at,
      waiting: e.source === 'queue',
      subject: e.subject,
      subjectId: e.subjectId,
      category: categoryOf(e),
      affiliation: unitAffiliation(e),
      newestSeq: othersSeq(e),
    });
    last = { entry: e, verb: parts.verb };
  }
  return rows;
}

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const pad = (n: number) => String(n).padStart(2, '0');

/** A local date and time like "7 Dec, 14:05". */
export function shortDateTime(at: number): string {
  const d = new Date(at);
  return `${d.getDate()} ${MONTHS[d.getMonth()]}, ${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

/** "just now", "2 min ago", "3 h ago", then a local date like "7 Dec, 14:05". */
export function timeAgo(at: number, now: number): string {
  const diff = now - at;
  if (diff < 60_000) return 'just now';
  if (diff < 3_600_000) return `${Math.floor(diff / 60_000)} min ago`;
  if (diff < 86_400_000) return `${Math.floor(diff / 3_600_000)} h ago`;
  return shortDateTime(at);
}

const startOfDay = (at: number) => new Date(new Date(at).setHours(0, 0, 0, 0)).getTime();

/** A day heading: "Today", "Yesterday", then "17 Nov" ("17 Nov 2025" in another year). */
export function dayLabel(at: number, now: number): string {
  const day = startOfDay(at);
  const today = startOfDay(now);
  if (day === today) return 'Today';
  if (day === startOfDay(today - 1)) return 'Yesterday';
  const d = new Date(at);
  const year = d.getFullYear() === new Date(now).getFullYear() ? '' : ` ${d.getFullYear()}`;
  return `${d.getDate()} ${MONTHS[d.getMonth()]}${year}`;
}

/** A row's time under its day: "2 min ago" today (or within the hour), the time of day ("19:01") before. */
export function rowTime(at: number, now: number): string {
  if (now - at >= 3_600_000 && startOfDay(at) !== startOfDay(now)) {
    const d = new Date(at);
    return `${pad(d.getHours())}:${pad(d.getMinutes())}`;
  }
  return timeAgo(at, now);
}

export type HistoryListItem = { type: 'day'; key: string; label: string } | { type: 'row'; key: string; row: HistoryRow };

/** Rows (newest first) with a heading before each day's first. */
export function withDays(rows: readonly HistoryRow[], now: number): HistoryListItem[] {
  const items: HistoryListItem[] = [];
  let day: number | null = null;
  for (const row of rows) {
    const d = startOfDay(row.at);
    if (d !== day) {
      day = d;
      items.push({ type: 'day', key: `day-${d}`, label: dayLabel(row.at, now) });
    }
    items.push({ type: 'row', key: row.key, row });
  }
  return items;
}
