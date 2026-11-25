import { groupRows, type HistoryEntry } from '@/features/history/rows';
import type { ActivityRow } from '@/features/sync/repository';
import { activityStatus, localNote, stoppedNote, waitingLine, type ActivityViewProps, type FixingRow, type WaitingReason } from '@/features/sync/menus/ActivityMenu';
import { problemMessage } from '@/lib/sync/problem-messages';
import type { SyncProblem } from '@/lib/sync/problems';

/** Development only: the Activity preview's states, in the order its chips show them. */
export const PREVIEW_STATES = ['synced', 'uploading', 'offline', 'fixing', 'local', 'starting', 'stopped', 'loading', 'empty', 'quiet'] as const;
export type PreviewState = (typeof PREVIEW_STATES)[number];

export const PREVIEW_LABELS: Record<PreviewState, string> = {
  synced: 'Synced',
  uploading: 'Uploading',
  offline: 'Offline',
  fixing: 'Needs fixing',
  local: 'Not synced',
  starting: 'Starting sync',
  stopped: 'Syncing stopped',
  loading: 'Loading more',
  empty: 'Empty',
  quiet: 'Empty, older mission',
};

const MIN = 60_000;
const HOUR = 60 * MIN;
const DAY = 24 * HOUR;

// One unit symbol per affiliation, so each badge color shows.
const SIDC = {
  friend: '10031000001211000000',
  hostile: '10061000001211000000',
  neutral: '10041000001211000000',
  unknown: '10011000001211000000',
};

const MISSION = 'Op Iron';

let seq = 0;
function e(over: Partial<HistoryEntry> & Pick<HistoryEntry, 'subjectId' | 'subjectName' | 'at'>): HistoryEntry {
  seq += 1;
  return {
    key: `sample-${seq}`,
    source: 'server',
    self: false,
    callsign: '',
    missionId: 'preview',
    subject: 'map_item',
    action: 'created',
    fields: [],
    values: {},
    itemKind: 'unit',
    sidc: SIDC.friend,
    ...over,
  };
}

/** The server's number for the teammate change that synced late: past every other. */
const LATE_SEQ = 9_000;

/**
 * Numbers the server's events as it would (in the order recorded, which here is by time, oldest first) and gives what
 * had been seen: everything until a few hours ago. So today's teammate changes, and one that synced late, are new.
 */
function numbered(entries: HistoryEntry[], now: number): { entries: HistoryEntry[]; seen: number } {
  const byTime = entries.filter((x) => x.source === 'server' && x.seq !== LATE_SEQ).sort((a, b) => a.at - b.at);
  const seqs = new Map(byTime.map((x, i) => [x.key, i + 1]));
  const seen = byTime.filter((x) => x.at < now - 6 * HOUR).length;
  return { entries: entries.map((x) => (seqs.has(x.key) ? { ...x, seq: seqs.get(x.key) } : x)), seen };
}

/** A mission's worth of changes over a week, by you and two teammates (and one with no callsign). */
function sampleEntries(now: number, waiting: boolean): HistoryEntry[] {
  const yesterday = now - DAY;
  const older = now - 6 * DAY;
  const viper = { callsign: 'VIPER 1' };
  const ghost = { callsign: 'GHOST' };
  const you = { self: true };
  const moved = { action: 'updated' as const, fields: ['geometry'] };
  return [
    ...(waiting
      ? [
          e({ ...you, source: 'queue', subjectId: 'bravo', subjectName: 'FRD-14', at: now - 1 * MIN }),
          e({ ...you, source: 'queue', subjectId: 'charlie', subjectName: 'FRD-15', at: now - 2 * MIN, ...moved }),
          e({ ...you, source: 'queue', subjectId: 'plred', subjectName: 'PL Red', itemKind: 'line', sidc: null, at: now - 3 * MIN, ...moved }),
          e({ ...you, source: 'queue', subject: 'overlay', subjectId: 'phase1', subjectName: 'Phase 1', itemKind: null, sidc: null, at: now - 4 * MIN }),
        ]
      : []),
    // Four moves close together read as one row: "4 edits".
    ...[12, 14, 16, 18].map((m) => e({ ...viper, subjectId: 'hos3', subjectName: 'HOS-3', sidc: SIDC.hostile, at: now - m * MIN, ...moved })),
    e({ ...ghost, subjectId: 'ea1', subjectName: 'EA-1', itemKind: 'polygon', sidc: null, at: now - 40 * MIN }),
    e({ ...ghost, subject: 'map_item_overlay', subjectId: 'ea1-friendly', subjectName: 'EA-1 → Friendly', itemKind: 'polygon', sidc: null, at: now - 39 * MIN }),
    e({ ...viper, subjectId: 'neu2', subjectName: 'NEU-2', sidc: SIDC.neutral, at: now - 2 * HOUR }),
    e({ ...viper, subjectId: 'unk1', subjectName: 'UNK-1', sidc: SIDC.unknown, at: now - 2 * HOUR - MIN }),
    e({ ...you, subject: 'overlay', subjectId: 'friendly', subjectName: 'Friendlyy', action: 'updated', fields: ['name'], values: { name: 'Friendlyy overlay' }, itemKind: null, sidc: null, at: now - 3 * HOUR }),
    e({ ...you, subject: 'overlay', subjectId: 'friendly', subjectName: 'Friendly', action: 'updated', fields: ['name'], values: { name: 'Friendlyy' }, itemKind: null, sidc: null, at: now - 3 * HOUR - MIN }),
    e({ ...you, subject: 'map_item_overlay', subjectId: 'frd12-friendly', subjectName: 'FRD-12 → Friendly', at: now - 4 * HOUR }),
    e({ ...you, subjectId: 'frd12', subjectName: 'FRD-12', at: now - 4 * HOUR - MIN }),
    e({ ...ghost, subjectId: 'bridge', subjectName: 'Bridge', itemKind: 'point', sidc: null, at: now - 5 * HOUR }),
    e({ ...ghost, subjectId: 'plred', subjectName: 'PL Red', itemKind: 'line', sidc: null, at: now - 5 * HOUR - MIN }),
    // Yesterday: a teammate with no callsign, a deleted item, a long name, the mission renamed.
    // Made offline yesterday, synced just now: dated yesterday, but recorded last, so new.
    e({ ...ghost, subjectId: 'op2', subjectName: 'OP-2', itemKind: 'point', sidc: null, at: yesterday + HOUR, seq: LATE_SEQ }),
    e({ subjectId: 'frd3', subjectName: 'FRD-3', action: 'updated', fields: ['notes'], at: yesterday }),
    e({ ...you, subjectId: 'hos9', subjectName: 'HOS-9', sidc: SIDC.hostile, action: 'deleted', at: yesterday - HOUR }),
    e({
      ...viper,
      subjectId: 'obs',
      subjectName: 'OBS Team',
      action: 'updated',
      fields: ['name'],
      values: { name: 'Forward Observation Team North Ridge' },
      at: yesterday - 2 * HOUR,
    }),
    e({ ...you, subject: 'mission', subjectId: 'preview', subjectName: 'Op 1', action: 'updated', fields: ['name'], values: { name: MISSION }, itemKind: null, sidc: null, at: yesterday - 3 * HOUR }),
    // Days ago: how it started.
    e({ ...you, subject: 'map_item_overlay', subjectId: 'frd8-fires', subjectName: 'FRD-8 → Fires', at: older }),
    e({ ...you, subject: 'overlay', subjectId: 'fires', subjectName: 'Fires', itemKind: null, sidc: null, at: older - MIN }),
    e({ ...you, subject: 'mission', subjectId: 'preview', subjectName: 'Op 1', itemKind: null, sidc: null, at: older - HOUR }),
  ];
}

/** Items still "on the phone": their rows show a chevron (which does nothing in the preview). */
const PRESENT = new Set(['hos3', 'ea1', 'neu2', 'unk1', 'frd12', 'bridge', 'plred', 'frd3', 'obs', 'bravo', 'charlie']);

const row = (over: Partial<ActivityRow> & Pick<ActivityRow, 'itemId' | 'category' | 'name'>): ActivityRow => ({
  problem: null,
  deleted: null,
  gone: false,
  protects: false,
  ...over,
});

/** While waiting: FRD-14, FRD-15, PL Red and the overlay Phase 1. */
const WAITING_TOTAL = 4;

/** Files that never synced: only this phone's own changes, and nothing waits to upload. */
const NEVER_SYNCED: ReadonlySet<PreviewState> = new Set(['local', 'starting']);

/** Why the sample's changes wait: uploading now, offline (also while something needs fixing), or syncing stopped. */
const WAITING_REASON: Partial<Record<PreviewState, WaitingReason>> = { uploading: 'uploading', offline: 'offline', fixing: 'offline', stopped: 'stopped' };

function problem(code: string, table: string, field: string | null = null): SyncProblem {
  return { rowId: code, table, missionId: 'preview', code, field, detail: null, createdAt: 0 };
}

function fixing(): FixingRow[] {
  const make = (r: ActivityRow, p: SyncProblem, noun: string, max?: number): FixingRow => ({
    ...r,
    problem: p,
    message: problemMessage(p, { mission: MISSION, item: r.name, noun, max }),
  });
  return [
    make(row({ itemId: 'long', category: 'unit', name: 'Alpha Platoon Forward Observation Team North', affiliation: 'friend' }), problem('too_long', 'map_items', 'name'), 'unit', 40),
    make(row({ itemId: 'hos4', category: 'unit', name: 'HOS-4', gone: true, affiliation: 'hostile' }), problem('row_deleted', 'map_items'), 'unit'),
    make(row({ itemId: 'frd7', category: 'unit', name: 'FRD-7', affiliation: 'friend' }), problem('linked_row_deleted', 'map_item_overlays'), 'unit'),
    make(row({ itemId: 'phase2', category: 'overlay', name: 'Phase 2', protects: true }), problem('restore_refused', 'overlays'), 'overlay'),
  ];
}

export type ActivitySample = Omit<ActivityViewProps, 'leading' | 'listProps' | 'onDismiss' | 'onAcknowledge' | 'openItem' | 'selfInitials'> & { canDismiss: boolean };

/** The header's badge in one state with `fixing` rows to fix (fewer once some are dismissed in the preview). */
export function sampleStatus(state: PreviewState, fixing: number): ActivityViewProps['status'] {
  const waiting = WAITING_REASON[state] ? WAITING_TOTAL : 0;
  return activityStatus({ loaded: true, fixing, waiting, synced: !NEVER_SYNCED.has(state), notSyncing: state === 'stopped' });
}

/** What Activity shows in one state, at `now`. */
export function activitySample(state: PreviewState, now: number): ActivitySample {
  const synced = !NEVER_SYNCED.has(state);
  // Starting sync: subscribed, with a name too long holding up the first sync (a pre-check finds only what editing fixes).
  const fix = state === 'fixing' ? fixing() : state === 'starting' ? fixing().slice(0, 1) : [];
  const reason = WAITING_REASON[state];
  const waiting = reason ? WAITING_TOTAL : 0;
  const { entries: all, seen } = numbered(sampleEntries(now, waiting > 0), now);
  // A file that never synced has only this phone's own changes.
  const entries = state === 'empty' || state === 'quiet' ? [] : synced ? all : all.filter((x) => x.self);
  return {
    status: sampleStatus(state, fix.length),
    // Not synced: signed in without a subscription. Starting sync: subscribed, the first sync still to come.
    localNote: state === 'local' ? localNote('no-subscription', 0) : state === 'starting' ? localNote('starting', fix.length) : null,
    fixing: fix,
    canDismiss: synced,
    waitingLine: reason ? waitingLine(waiting, reason) : null,
    uploading: reason === 'uploading',
    stoppedNote: state === 'stopped' ? stoppedNote(now - 2 * DAY) : null,
    history: {
      loaded: true,
      rows: groupRows(entries),
      more: state === 'loading',
      missionOlderThanWindow: state !== 'empty' && state !== 'loading',
      present: PRESENT,
    },
    seen,
    clock: now,
  };
}
