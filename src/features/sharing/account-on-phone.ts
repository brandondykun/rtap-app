import type { AppDb } from '@/lib/db/app-db';
import { Tables } from '@/lib/db/schema';

/**
 * When this account's file reached this phone (ms): recorded the first time it's asked for, then kept. What happened in
 * a mission before then (a departure, a numbered callsign) the phone never saw, so it isn't told as news.
 */
export async function onPhoneSince(db: AppDb): Promise<number> {
  await db.execute(`INSERT OR IGNORE INTO ${Tables.accountOnPhone} (id, opened_at) VALUES ('this', ?)`, [Date.now()]);
  const row = await db.getOptional<{ opened_at: number }>(`SELECT opened_at FROM ${Tables.accountOnPhone} WHERE id = 'this'`);
  return row?.opened_at ?? 0;
}
