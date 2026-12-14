import { Tables } from './schema';

/** Shared with other users once a file syncs. The app reads and writes them by these plain names. */
export const SYNCED_TABLES = [Tables.missions, Tables.mapItems, Tables.overlays, Tables.mapItemOverlays] as const;

export type SyncedTable = (typeof SYNCED_TABLES)[number];

/** Per-device state. Never synced. */
export const LOCAL_ONLY_TABLES = [
  Tables.itemViewState,
  Tables.missionViewState,
  Tables.overlayViewState,
  Tables.syncProblems,
  Tables.syncCopiedMissions,
  Tables.syncRestoredRows,
  Tables.activityLog,
  Tables.sharingNotices,
  Tables.departedMissions,
  Tables.pendingLeaves,
  Tables.accountOnPhone,
  Tables.copyIds,
] as const;

/**
 * Tables the server sends and the app never writes, keyed by their synced name (they read as `mission_events`,
 * `mission_members` and `inbox`). Never uploaded: the connector drops anything queued under them.
 */
export const READ_ONLY_SYNCED_TABLES = [`synced_${Tables.missionEvents}`, `synced_${Tables.missionMembers}`, `synced_${Tables.inbox}`] as const;

/** Each shared table's synced table: the name the server sends rows under and uploads are queued under. */
export const SYNCED_TABLE_NAMES: Record<SyncedTable, string> = {
  missions: 'synced_missions',
  map_items: 'synced_map_items',
  overlays: 'synced_overlays',
  map_item_overlays: 'synced_map_item_overlays',
};

/** The plain table name the app uses for a synced table (`synced_missions` → `missions`), or null for any other name. */
export function deviceTable(syncedName: string): string | null {
  return SYNCED_TABLES.find((table) => SYNCED_TABLE_NAMES[table] === syncedName) ?? null;
}
