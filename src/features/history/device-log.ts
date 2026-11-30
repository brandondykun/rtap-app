import type { AppDb, AppDbTx } from '@/lib/db/app-db';
import type { CommandContext } from '@/lib/db/command-context';
import { insertRows, type SqlValue } from '@/lib/db/insert-rows';
import { newId } from '@/lib/db/new-id';
import { Tables } from '@/lib/db/schema';
import { isMissionPersonal } from '@/lib/db/shared-views';

/** How far back the history reaches. */
export const HISTORY_DAYS = 30;
/** The most entries kept per mission on a device. */
export const DEVICE_LOG_CAP = 5000;

const DAY_MS = 86_400_000;

export type DeviceChange = {
  missionId: string;
  subject: 'mission' | 'map_item' | 'overlay' | 'map_item_overlay';
  subjectId: string;
  action: 'created' | 'updated' | 'deleted';
  fields?: string[];
  values?: Record<string, SqlValue>;
  /** For a link, "<item name> → <overlay name>", as the server writes it. */
  subjectName?: string | null;
  itemKind?: string | null;
  sidc?: string | null;
  at: number;
};

/**
 * Logs a change on this device, in the caller's transaction. A shared mission gets its log from the server instead; a
 * personal one (any mission of a file that doesn't sync) is logged here, while it exists.
 */
export async function recordChange(tx: AppDbTx, ctx: CommandContext, change: DeviceChange): Promise<void> {
  if (ctx.synced && !(await isMissionPersonal(tx, change.missionId))) return;
  await insertRows(tx, Tables.activityLog, [
    {
      id: newId(),
      mission_id: change.missionId,
      subject: change.subject,
      subject_id: change.subjectId,
      action: change.action,
      changed_fields: JSON.stringify(change.fields ?? []),
      new_values: JSON.stringify(change.values ?? {}),
      subject_name: change.subjectName ?? null,
      item_kind: change.itemKind ?? null,
      sidc: change.sidc ?? null,
      occurred_at: change.at,
    },
  ]);
}

/** Drops entries older than the history window, then all but the newest `DEVICE_LOG_CAP` of each mission. */
export async function pruneDeviceLog(db: AppDb, now: number): Promise<void> {
  await db.writeTransaction(async (tx) => {
    await tx.execute(`DELETE FROM ${Tables.activityLog} WHERE occurred_at < ?`, [now - HISTORY_DAYS * DAY_MS]);
    await tx.execute(
      `DELETE FROM ${Tables.activityLog} WHERE id IN (
         SELECT id FROM (
           SELECT id, ROW_NUMBER() OVER (PARTITION BY mission_id ORDER BY occurred_at DESC, id DESC) AS n
           FROM ${Tables.activityLog}
         ) WHERE n > ?
       )`,
      [DEVICE_LOG_CAP],
    );
  });
}
