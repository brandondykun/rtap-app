import { column, type ColumnsType, Schema, Table, type TableOptions } from '@powersync/common';

export const Tables = {
  missions: 'missions',
  mapItems: 'map_items',
  itemViewState: 'item_view_state',
  missionViewState: 'mission_view_state',
  overlays: 'overlays',
  mapItemOverlays: 'map_item_overlays',
  overlayViewState: 'overlay_view_state',
  syncProblems: 'sync_problems',
  syncCopiedMissions: 'sync_copied_missions',
  syncRestoredRows: 'sync_restored_rows',
  missionEvents: 'mission_events',
  activityLog: 'activity_log',
  missionMembers: 'mission_members',
  sharingNotices: 'sharing_notices',
  departedMissions: 'departed_missions',
  pendingLeaves: 'pending_leaves',
  accountOnPhone: 'account_on_phone',
  copyIds: 'copy_ids',
  inbox: 'inbox',
} as const;

/** A table's columns and indexes. Built into a fresh `Table` per schema, since a `Table` carries its options. */
type TableDef = { columns: ColumnsType; indexes?: TableOptions['indexes'] };

// `id` is implicit: PowerSync adds it as the text primary key. Booleans are 0/1 integers, timestamps ms integers.
const missions: TableDef = {
  columns: {
    name: column.text,
    created_by: column.text,
    created_at: column.integer,
    updated_at: column.integer,
    /**
     * Server-owned (synced files only; null in a local file): 1 while members other than the owner may invite and
     * answer join requests, the owner's public ID, and the join code its QR shows. Changed through the API, never
     * uploaded (the connector strips them).
     */
    members_can_invite: column.integer,
    owner_public_id: column.text,
    join_code: column.text,
    /**
     * Server-owned too: whether a shared mission runs. It does once started (ISO text), until ended, and before
     * `runs_until` (when it stops on its own: idle, or its host's plan ending). See `features/sharing/mission-run.ts`.
     */
    started_at: column.text,
    ended_at: column.text,
    runs_until: column.text,
    /**
     * Server-owned too: its seats, for "4 / 9 members". Its host's plan's seats, and an Op Pass's on it until
     * `pass_until` (ISO text); the seats now are the larger of those still applying (`seatsAt`).
     */
    plan_seats: column.integer,
    pass_seats: column.integer,
    pass_until: column.text,
    /**
     * Server-owned too: 1 for the owner's mission synced to the cloud but never shared (sync only), and since when
     * (ISO text) nothing pays for it (null while covered); after 30 days uncovered the server takes it off.
     */
    sync_only: column.integer,
    uncovered_since: column.text,
    /** Server-owned too: when the owner last stopped everyone's location sharing (ISO text); null if never. */
    location_stopped_at: column.text,
  },
};

const mapItems: TableDef = {
  columns: {
    mission_id: column.text,
    kind: column.text,
    geometry: column.text,
    sidc: column.text,
    name: column.text,
    notes: column.text,
    style: column.text,
    elevation_m: column.real,
    threat_range_m: column.real,
    horizontal_range_m: column.real,
    vertical_range_ft: column.real,
    created_by: column.text,
    updated_by: column.text,
    created_at: column.integer,
    updated_at: column.integer,
  },
  indexes: { mission: ['mission_id'], kind: ['kind'] },
};

const itemViewState: TableDef = {
  columns: {
    map_item_id: column.text,
    hidden: column.integer,
    show_ring: column.integer,
    updated_at: column.integer,
  },
  indexes: { map_item: ['map_item_id'] },
};

const missionViewState: TableDef = {
  columns: {
    mission_id: column.text,
    last_opened_at: column.integer,
    camera: column.text,
    snapshot: column.text,
    /** 1 while this device hides the mission's base (items in no overlay). */
    base_hidden: column.integer,
    /**
     * The newest server event of the mission seen on this device (its id): anyone else's later one is new in Activity.
     * Null until the mission is first opened here, which sets it, so its history before then isn't all new.
     */
    activity_seen_event: column.integer,
    updated_at: column.integer,
  },
  indexes: { mission: ['mission_id'] },
};

/**
 * A mission's overlays: named, ordered sets of items ("Phase 1", "Fires") that can be shown or hidden together. Items in
 * no overlay are the base and always show. Shared with the mission once it syncs (with map_item_overlays).
 */
const overlays: TableDef = {
  columns: {
    mission_id: column.text,
    name: column.text,
    sort_order: column.integer,
    created_by: column.text,
    created_at: column.integer,
    updated_at: column.integer,
  },
  indexes: { mission: ['mission_id'] },
};

/** Which overlays an item is in (any number; none is the base). */
const mapItemOverlays: TableDef = {
  columns: {
    mission_id: column.text,
    map_item_id: column.text,
    overlay_id: column.text,
    created_at: column.integer,
  },
  indexes: { item: ['map_item_id'], overlay: ['overlay_id'] },
};

/** This device's view of an overlay: hidden or shown. Never synced, like item_view_state. */
const overlayViewState: TableDef = {
  columns: {
    overlay_id: column.text,
    hidden: column.integer,
    updated_at: column.integer,
  },
  indexes: { overlay: ['overlay_id'] },
};

/** Rows the server refused when uploading, one per problem (`id` is the refused row's id). Never synced. */
const syncProblems: TableDef = {
  columns: {
    table_name: column.text,
    mission_id: column.text,
    code: column.text,
    field: column.text,
    detail: column.text,
    created_at: column.integer,
    /** The app version and update that recorded it (`appVersionKey`): a `restore_refused` one is tried again after an update. */
    app_version: column.text,
    /** When the person said they'd seen it (Activity's Got it): no longer listed, still kept. */
    acknowledged_at: column.integer,
  },
};

/** Missions already copied from the local tables into the synced ones on this file. Never synced. */
const syncCopiedMissions: TableDef = {
  columns: {
    mission_id: column.text,
    copied_at: column.integer,
  },
};

/**
 * Rows restored from a file's local originals under new ids (`id` is the new row's id), with the original row and its
 * mission: while a restored row waits to upload or has a problem, its mission's originals are kept. Never synced.
 */
const syncRestoredRows: TableDef = {
  columns: {
    table_name: column.text,
    restored_from: column.text,
    mission_id: column.text,
    restored_at: column.integer,
    /** Restored again after a refused copy the person had acknowledged: if this one is refused too, it stays acknowledged. */
    acknowledged_at: column.integer,
  },
  indexes: { mission: ['mission_id'] },
};

/**
 * A mission's event log as the server keeps it: who changed what, when. Synced down only (the app never writes it);
 * the table is keyed `synced_mission_events` and reads as `mission_events` in both schemas. `changed_fields` and
 * `new_values` are JSON text.
 */
const missionEvents: TableDef = {
  columns: {
    mission_id: column.text,
    actor_public_id: column.text,
    actor_callsign: column.text,
    occurred_at: column.integer,
    subject: column.text,
    subject_id: column.text,
    action: column.text,
    changed_fields: column.text,
    new_values: column.text,
    subject_name: column.text,
    item_kind: column.text,
    sidc: column.text,
  },
  indexes: { mission: ['mission_id'] },
};

/** This device's own change log for a file that doesn't sync, in the shape of mission_events. Never synced. */
const activityLog: TableDef = {
  columns: {
    mission_id: column.text,
    subject: column.text,
    subject_id: column.text,
    action: column.text,
    changed_fields: column.text,
    new_values: column.text,
    subject_name: column.text,
    item_kind: column.text,
    sidc: column.text,
    occurred_at: column.integer,
  },
  indexes: { mission: ['mission_id'] },
};

/**
 * A mission's members as the server keeps them: synced down only (changes go through the API, the connector never
 * uploads them). Keyed `synced_mission_members`, read as `mission_members` in both schemas; a file that doesn't sync has
 * none. The own row is sent while `departing`; others' departing rows are not. `departure_reason` is '' when unset,
 * `departure_token` (the departure's UUID, naming its copy) null when not departing, `joined_at` ISO text. `first_name`,
 * `last_name` and `rank` are the member's optional profile, '' or null when unset.
 */
const missionMembers: TableDef = {
  columns: {
    mission_id: column.text,
    public_id: column.text,
    callsign: column.text,
    first_name: column.text,
    last_name: column.text,
    rank: column.text,
    /** This mission's callsign and rank ('' or null: the account's), and `callsign_note` (`''`, `numbered` or `kept`). */
    mission_callsign: column.text,
    mission_rank: column.text,
    /** Their role in this mission: a 2525D dismounted individual entity ('' or null: Unspecified), and 1 with the leader mark. */
    mission_role: column.text,
    mission_leader: column.integer,
    callsign_note: column.text,
    /** When the note was set (ISO, null without one): a phone only tells the person about a note set after the account reached it. */
    callsign_note_at: column.text,
    is_owner: column.integer,
    /** `active` or `departing`. */
    state: column.text,
    departure_reason: column.text,
    departure_token: column.text,
    joined_at: column.text,
  },
  indexes: { mission: ['mission_id'] },
};

/**
 * Notices for the top of Missions (a departure, a force remove, a leave on another phone), kept until dismissed. One
 * per `(mission_id, departed_at)`, so none repeats; `departed_at` is the server's ISO text ('' when unknown). Never synced.
 */
const sharingNotices: TableDef = {
  columns: {
    mission_id: column.text,
    mission_name: column.text,
    /** A departure reason (`removed`, `mission_deleted`, `left`, `force_removed`), `left_no_copy`, or '' when unknown. */
    reason: column.text,
    departed_at: column.text,
    created_at: column.integer,
    /** When the person dismissed it: no longer shown, still kept so it isn't added again. */
    dismissed_at: column.integer,
    /** A callsign notice (`callsign_numbered` / `callsign_kept`): the callsign shown in the mission, and the account's. */
    callsign: column.text,
    other_callsign: column.text,
  },
  indexes: { mission: ['mission_id'] },
};

/**
 * Missions this file has left (copied and acknowledged) that sync can't remove yet, e.g. while it isn't syncing: the
 * list hides them. Dropped once sync no longer has the mission, or it is active again. Never synced.
 */
const departedMissions: TableDef = {
  columns: {
    mission_id: column.text,
    departed_at: column.text,
    created_at: column.integer,
    /** The departure copy's mission id when one was made, so the map left open on the mission can offer it. Null before it was kept. */
    copy_id: column.text,
    /**
     * The departure's token once handled here (null in rows from before it). A mission taken off the server keeps its
     * departure listed and its row syncing for 30 days: with this token it is handled once per device, so its notice
     * isn't added again and a copy the user deleted isn't made again.
     */
    token: column.text,
  },
  indexes: { mission: ['mission_id'] },
};

/**
 * A leave not confirmed by the server yet (asked, refused, or no answer), by mission (`id` is the mission's id): its
 * departure token, reused by the next Leave of the mission while its copy is still on the phone, so a retry refreshes
 * that copy instead of making another (and matches the token the server may already have recorded); a departure with
 * this token is this phone's leave, and its notice says so. Also reused when no copy was ever made with it (`copied`).
 * Kept when the server says the account isn't a member (that may be this leave's earlier try, whose departure is still
 * to come); dropped when the leave is over: it succeeded, its departure is noted, or the account rejoined. Never synced.
 */
const pendingLeaves: TableDef = {
  columns: {
    mission_id: column.text,
    token: column.text,
    /** 1 once a copy was made with the token (it may since have been deleted), else 0; null in rows from before it. */
    copied: column.integer,
    created_at: column.integer,
  },
};

/**
 * When this file (one account's missions on this phone) was first checked for departures, as one row (`id` 'this'):
 * a departure from before then is one this phone never had, so it gets no notice. Never synced.
 */
const accountOnPhone: TableDef = {
  columns: {
    opened_at: column.integer,
  },
};

/**
 * This device's departure and lapsed copies, row by row: for a copy (`copy_key`: `<purpose>:<token>:<original
 * mission>`, see `copyMissionIn`), each original row's id (the mission's, an overlay's, an item's or a link's) and its
 * copy's. Every device gives its copy fresh random ids, so the copy it later syncs or shares never hides another
 * device's own copy; this record lets a repeat or later update of the same departure or lapse land in the same copy
 * here. Dropped once the copy is gone (`pruneCopyIds`). Never synced.
 */
const copyIds: TableDef = {
  columns: {
    copy_key: column.text,
    original_id: column.text,
    copy_id: column.text,
  },
  indexes: { copy: ['copy_key'] },
};

/**
 * When the signed-in user's invites or join requests (or, for an approver, a mission's pending ones) last changed (ISO
 * text): the server's stamp, synced down only to its user. The app fetches those lists again when it moves
 * (`features/sharing/inbox.ts`). Keyed `synced_inbox`, read as `inbox`; one row at most, none in a file that doesn't sync.
 */
const inbox: TableDef = {
  columns: {
    changed_at: column.text,
  },
};

const localOnly = (def: TableDef, viewName?: string) =>
  new Table(def.columns, { localOnly: true, indexes: def.indexes, viewName });

/** The tables shared with a mission's members once a file syncs, by their plain (device) name. */
const SHARED = {
  [Tables.missions]: missions,
  [Tables.mapItems]: mapItems,
  [Tables.overlays]: overlays,
  [Tables.mapItemOverlays]: mapItemOverlays,
} satisfies Record<string, TableDef>;

type SharedTable = keyof typeof SHARED;

/**
 * Columns of a shared table the server owns: they come down with its rows (null in a file that doesn't sync) but are
 * changed through the API, never uploaded (the connector strips them) nor copied.
 */
export const SERVER_OWNED_COLUMNS: Partial<Record<SharedTable, readonly string[]>> = {
  [Tables.missions]: ['members_can_invite', 'owner_public_id', 'join_code', 'started_at', 'ended_at', 'runs_until', 'plan_seats', 'pass_seats', 'pass_until', 'sync_only', 'uncovered_since', 'location_stopped_at'],
};

/**
 * A shared table's columns the app writes, `id` first: the one list for code that copies its rows between tables.
 * Server-owned columns aren't among them.
 */
export function sharedColumns(table: SharedTable): string[] {
  const owned = SERVER_OWNED_COLUMNS[table] ?? [];
  return ['id', ...Object.keys(SHARED[table].columns).filter((c) => !owned.includes(c))];
}

/** A shared table's columns, `id` first, server-owned ones included: every column its rows carry. */
export function allColumns(table: SharedTable): string[] {
  return ['id', ...Object.keys(SHARED[table].columns)];
}

/** Where a synced file keeps a shared table's local rows: personal missions, and a shared mission's originals. */
export const localTable = (table: SharedTable) => `local_${table}`;

/**
 * The database's tables, for a file that syncs or one that doesn't. Each shared table exists twice:
 *
 * - local-only, keyed by its plain name (`missions`): every row of a file that doesn't sync. Its key never changes,
 *   because PowerSync deletes the rows of a local-only table that is removed, renamed or made synced. Once the file
 *   syncs it reads as `local_<name>` and keeps its personal missions (never uploaded) and a shared mission's originals.
 * - synced, keyed `synced_<name>` (the table name the server sends): the missions the account shares or joined. Reads
 *   as `synced_<name>` once the file syncs (`inactive_synced_<name>` before).
 *
 * The app always queries the plain names. In a file that doesn't sync they are the local tables; in one that syncs they
 * are views over both (`shared-views.ts`), so personal missions stay on the phone while shared ones sync. View state
 * stays local-only.
 */
export function makeSchema(synced: boolean): Schema {
  const shared = Object.fromEntries(
    Object.entries(SHARED).flatMap(([name, def]) => [
      [name, localOnly(def, synced ? localTable(name as SharedTable) : name)],
      [`synced_${name}`, new Table(def.columns, {
          indexes: def.indexes,
          viewName: synced ? `synced_${name}` : `inactive_synced_${name}`,
          // A queued DELETE has no mission_id of its own: keep the old one so sync state can place it in its mission.
          // The old name too, so a waiting rename can say what it was called before.
          trackPrevious: { columns: [...(name === Tables.missions ? [] : ['mission_id']), ...(name === Tables.mapItemOverlays ? [] : ['name'])] },
          // A delete is queued with its edit time in `_metadata` (see `deleteRows`), sent as the DELETE's `updated_at`.
          trackMetadata: true,
        }),
      ],
    ]),
  );
  return new Schema({
    ...shared,
    [Tables.itemViewState]: localOnly(itemViewState),
    [Tables.missionViewState]: localOnly(missionViewState),
    [Tables.overlayViewState]: localOnly(overlayViewState),
    [Tables.syncProblems]: localOnly(syncProblems),
    [Tables.syncCopiedMissions]: localOnly(syncCopiedMissions),
    [Tables.syncRestoredRows]: localOnly(syncRestoredRows),
    [Tables.activityLog]: localOnly(activityLog),
    [Tables.sharingNotices]: localOnly(sharingNotices),
    [Tables.departedMissions]: localOnly(departedMissions),
    [Tables.pendingLeaves]: localOnly(pendingLeaves),
    [Tables.accountOnPhone]: localOnly(accountOnPhone),
    [Tables.copyIds]: localOnly(copyIds),
    // Read-only and synced in both schemas, with no local twin: nothing to copy when a file starts to sync.
    [`synced_${Tables.missionEvents}`]: new Table(missionEvents.columns, {
      indexes: missionEvents.indexes,
      viewName: Tables.missionEvents,
      trackPrevious: false,
    }),
    [`synced_${Tables.missionMembers}`]: new Table(missionMembers.columns, {
      indexes: missionMembers.indexes,
      viewName: Tables.missionMembers,
      trackPrevious: false,
    }),
    [`synced_${Tables.inbox}`]: new Table(inbox.columns, { viewName: Tables.inbox, trackPrevious: false }),
  });
}

/** The schema of a file that doesn't sync. */
export const appSchema = makeSchema(false);
