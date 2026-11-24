import { notifyError } from '@/features/feedback/feedback';
import { ITEM_COPY } from '@/features/map-items/menus/item-menus';
import { itemCategory } from '@/features/symbology/categories';
import type { AppDb } from '@/lib/db/app-db';
import { Tables } from '@/lib/db/schema';
import type { SyncLimits } from '@/lib/sync/limits';
import { problemMessage, type ProblemNames } from '@/lib/sync/problem-messages';
import type { SyncProblem } from '@/lib/sync/problems';

/** Shown for a mission the phone no longer has a name for. */
const UNKNOWN_MISSION = 'Unknown mission';

type ItemRow = { name: string | null; kind: string; sidc: string | null };

/** One row's value, or null when the row or the table is missing (a file's originals exist only once it syncs). */
async function lookup<T>(db: AppDb, sql: string, id: string): Promise<T | null> {
  try {
    return await db.getOptional<T>(sql, [id]);
  } catch {
    return null;
  }
}

/** A mission's or overlay's name: from the rows the app sees, else the file's originals. */
async function nameIn(db: AppDb, table: string, id: string): Promise<string | null> {
  for (const from of [table, `inactive_local_${table}`]) {
    const row = await lookup<{ name: string | null }>(db, `SELECT name FROM ${from} WHERE id = ?`, id);
    if (row) return row.name;
  }
  return null;
}

async function itemIn(db: AppDb, id: string): Promise<ItemRow | null> {
  for (const from of [Tables.mapItems, `inactive_local_${Tables.mapItems}`]) {
    const row = await lookup<ItemRow>(db, `SELECT name, kind, sidc FROM ${from} WHERE id = ?`, id);
    if (row) return row;
  }
  return null;
}

function itemNames(item: ItemRow | null): Pick<ProblemNames, 'item' | 'noun'> {
  if (!item) return { item: null, noun: 'mission' };
  const copy = ITEM_COPY[itemCategory(item)];
  return { item: item.name || copy.title, noun: copy.noun };
}

/** What the person calls the problem's mission and row, for its message. */
export async function problemNames(db: AppDb, p: SyncProblem, limits: SyncLimits | null): Promise<ProblemNames> {
  const mission = (await nameIn(db, Tables.missions, p.missionId)) || UNKNOWN_MISSION;
  const max = p.field ? limits?.fields[p.table]?.[p.field] : undefined;
  let names: Pick<ProblemNames, 'item' | 'noun'> = { item: null, noun: 'mission' };
  if (p.table === Tables.mapItems) names = itemNames(await itemIn(db, p.rowId));
  else if (p.table === Tables.overlays) names = { item: (await nameIn(db, Tables.overlays, p.rowId)) || 'Overlay', noun: 'overlay' };
  else if (p.table === Tables.mapItemOverlays) {
    // A link is named by the item it adds.
    const link = await lookup<{ map_item_id: string }>(db, `SELECT map_item_id FROM ${Tables.mapItemOverlays} WHERE id = ?`, p.rowId);
    names = itemNames(link ? await itemIn(db, link.map_item_id) : null);
  }
  return { mission, ...names, ...(max === undefined ? {} : { max }) };
}

/** One error toast for these problems: the first one's what and fix, and how many more are listed in Activity. */
export async function toastProblems(db: AppDb, problems: SyncProblem[], limits: SyncLimits | null): Promise<void> {
  const [first] = problems;
  if (!first) return;
  const { what, fix } = problemMessage(first, await problemNames(db, first, limits));
  const more = problems.length - 1;
  notifyError(what, more > 0 ? `${fix} And ${more} more in Activity.` : fix);
}
