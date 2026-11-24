import { ITEM_COPY } from '@/features/map-items/menus/item-menus';
import { itemCategory, type ItemCategory } from '@/features/symbology/categories';

export { HISTORY_DAYS } from './device-log';

/** Entries written close together by one person on one thing read as one row. */
export const GROUP_WINDOW_MS = 600_000;
/** How many rows a page of history holds. */
export const HISTORY_PAGE = 50;

export type HistoryEntry = {
  key: string;
  source: 'server' | 'queue' | 'device';
  self: boolean;
  callsign: string;
  missionId: string;
  subject: 'mission' | 'map_item' | 'overlay' | 'map_item_overlay';
  subjectId: string;
  action: 'created' | 'updated' | 'deleted';
  fields: string[];
  values: Record<string, unknown>;
  subjectName: string;
  itemKind: string | null;
  sidc: string | null;
  at: number;
};

export type HistoryRow = {
  key: string;
  actor: string;
  text: string;
  count: number;
  at: number;
  waiting: boolean;
  subject: HistoryEntry['subject'];
  subjectId: string;
  /** `item`: an item whose kind no source knows (a queued delete whose row and history are both gone). */
  category: ItemCategory | 'item' | 'overlay' | 'mission';
};

/** Newest first (ties by key); a first copy's server "added" events and device duplicates of server entries are hidden. */
export function mergeEntries(server: HistoryEntry[], queue: HistoryEntry[], device: HistoryEntry[]): HistoryEntry[] {
  const deviceCreated = new Set(device.filter((e) => e.action === 'created').map((e) => e.subjectId));
  const keptServer = server.filter((e) => !(e.self && e.action === 'created' && deviceCreated.has(e.subjectId)));
  const seen = new Set(keptServer.map((e) => `${e.subjectId}|${e.action}|${e.at}`));
  const keptDevice = device.filter((e) => !seen.has(`${e.subjectId}|${e.action}|${e.at}`));
  return [...keptServer, ...queue, ...keptDevice].sort((a, b) => b.at - a.at || (a.key < b.key ? -1 : a.key > b.key ? 1 : 0));
}

function actorOf(e: HistoryEntry): string {
  return e.self ? 'You' : e.callsign || 'Someone';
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

function itemLabel(name: string, e: HistoryEntry): string {
  return name.trim() || kindLabel(e);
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

/** " Alpha" when the old name is known, else "". */
const fromName = (e: HistoryEntry) => (oldName(e) ? ` ${oldName(e)}` : '');

type Described = { verb: string; text: string };

function describeParts(e: HistoryEntry): Described {
  const name = e.subjectName;
  if (e.subject === 'mission') {
    if (e.action === 'created') return { verb: 'created', text: 'created the mission' };
    if (e.action === 'deleted') return { verb: 'deleted', text: 'deleted the mission' };
    if (e.fields.includes('name')) return { verb: 'renamed', text: `renamed the mission${fromName(e)} to ${newName(e)}` };
    return { verb: 'changed', text: 'changed the mission' };
  }
  if (e.subject === 'overlay') {
    if (e.action === 'created') return { verb: 'added', text: `added the overlay ${name}` };
    if (e.action === 'deleted') return { verb: 'deleted', text: `deleted the overlay ${name}` };
    if (e.fields.includes('name')) return { verb: 'renamed', text: `renamed the overlay${fromName(e)} to ${newName(e)}` };
    return { verb: 'changed', text: `changed the overlay ${name}` };
  }
  if (e.subject === 'map_item_overlay') {
    const [itemPart, ...rest] = name.split(' → ');
    const overlay = rest.join(' → ').trim() || 'an overlay';
    const item = itemLabel(itemPart, e);
    if (e.action === 'deleted') return { verb: 'removed', text: `removed ${item} from ${overlay}` };
    if (e.action === 'created') return { verb: 'added', text: `added ${item} to ${overlay}` };
    return { verb: 'changed', text: `changed ${item} in ${overlay}` };
  }
  const item = itemLabel(name, e);
  if (e.action === 'created') return { verb: 'added', text: `added ${item}` };
  if (e.action === 'deleted') return { verb: 'deleted', text: `deleted ${item}` };
  if (e.fields.includes('geometry')) return { verb: 'moved', text: `moved ${item}` };
  // "renamed Alpha to Bravo 2"; its kind when the old name is unknown: "renamed a unit to Bravo 2".
  if (e.fields.includes('name')) return { verb: 'renamed', text: `renamed ${oldName(e) || kindLabel(e)} to ${newName(e)}` };
  if (e.fields.includes('notes')) return { verb: 'edited notes', text: `edited notes on ${item}` };
  return { verb: 'changed', text: `changed ${item}` };
}

/** Who did what, as the sentence the Activity panel shows. */
export function describe(e: HistoryEntry): { actor: string; text: string } {
  return { actor: actorOf(e), text: describeParts(e).text };
}

function categoryOf(e: HistoryEntry): HistoryRow['category'] {
  if (e.subject === 'mission') return 'mission';
  if (e.subject === 'overlay') return 'overlay';
  return itemCategoryOf(e);
}

/** Entries must be newest first. Renames never group: each one shows the name it gave. */
export function groupRows(entries: HistoryEntry[]): HistoryRow[] {
  const rows: HistoryRow[] = [];
  let last: { entry: HistoryEntry; verb: string } | null = null;
  let baseText = '';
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
      prev.waiting === (e.source === 'queue') &&
      last.entry.at - e.at <= GROUP_WINDOW_MS
    ) {
      prev.count += 1;
      prev.text = `${baseText} (${prev.count}×)`;
      last = { entry: e, verb: parts.verb };
      continue;
    }
    baseText = parts.text;
    rows.push({ key: e.key, actor, text: parts.text, count: 1, at: e.at, waiting: e.source === 'queue', subject: e.subject, subjectId: e.subjectId, category: categoryOf(e) });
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
