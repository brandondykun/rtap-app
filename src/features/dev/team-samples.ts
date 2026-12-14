import type { Member } from '@/features/sharing/roles';
import { rosterRows, searchableOf, type RosterRow, type Searchable } from '@/features/team/roster';
import type { Teammate } from '@/stores/teammates';

/** Development only: the Team preview's states, in the order its chips show them. */
export const TEAM_PREVIEW_STATES = ['all', 'you-off', 'not-running', 'long', 'solo'] as const;
export type TeamPreviewState = (typeof TEAM_PREVIEW_STATES)[number];

export const TEAM_PREVIEW_LABELS: Record<TeamPreviewState, string> = {
  all: 'Every state',
  'you-off': 'You not sharing',
  'not-running': 'Not running',
  long: 'Long list',
  solo: 'Only you',
};

export type TeamSample = { rows: RosterRow[]; me: Searchable; youOn: boolean; running: boolean; memberCount: number; waiting: number };

const MIN = 60_000;
const MISSION = 'preview';
const ME = 'me';

const member = (publicId: string, callsign: string, rank = '', firstName = '', lastName = ''): Member => ({
  publicId,
  callsign,
  firstName,
  lastName,
  rank,
  missionCallsign: '',
  missionRank: '',
  missionRole: '',
  missionLeader: false,
  callsignNote: '',
  isOwner: false,
  joinedAt: '2026-01-01',
});

const at = (publicId: string, i: number, nowMs: number, ageMs: number, source: Teammate['source']): Teammate => ({
  publicId,
  lat: 38.88 + i * 0.002,
  lon: -77.03 - i * 0.002,
  heading: null,
  accuracy: 5,
  seenAtMs: nowMs - ageMs,
  source,
});

/** One member in each marker state, each age the map can label. */
function everyState(nowMs: number): { members: Member[]; teammates: Record<string, Teammate> } {
  const members = [
    member(ME, 'USER 9', 'CPT', 'Sam', 'Reyes'),
    member('viper', 'VIPER 1', 'SGT'),
    member('ghost', 'GHOST 2', 'SPC'),
    member('hawk', 'HAWK 3', 'CPL'),
    member('user10', 'USER 10', 'PFC'),
    member('raven', 'RAVEN'),
  ];
  const teammates = {
    viper: at('viper', 1, nowMs, 5_000, 'live'),
    ghost: at('ghost', 2, nowMs, 20_000, 'background'),
    hawk: at('hawk', 3, nowMs, 4 * MIN, 'background'),
    user10: at('user10', 4, nowMs, 126 * MIN, 'live'),
  };
  return { members, teammates };
}

/** Thirty members across every state, for scrolling and search. */
function longList(nowMs: number): { members: Member[]; teammates: Record<string, Teammate> } {
  const names = ['ALPHA', 'BRAVO', 'CHARLIE', 'DELTA', 'ECHO', 'FOXTROT', 'GOLF', 'HOTEL', 'INDIA', 'JULIET', 'KILO', 'LIMA', 'MIKE', 'NOVEMBER', 'OSCAR'];
  const members = [member(ME, 'USER 9', 'CPT')];
  const teammates: Record<string, Teammate> = {};
  for (let i = 0; i < 29; i += 1) {
    const id = `m${i}`;
    members.push(member(id, `${names[i % names.length]} ${Math.floor(i / names.length) + 1}`, i % 3 === 0 ? 'SGT' : 'PFC'));
    const kind = i % 5;
    if (kind === 0) teammates[id] = at(id, i, nowMs, 5_000, 'live');
    if (kind === 1) teammates[id] = at(id, i, nowMs, 10_000, 'background');
    if (kind === 2) teammates[id] = at(id, i, nowMs, (i + 2) * MIN, 'live');
    if (kind === 3) teammates[id] = at(id, i, nowMs, (i + 61) * MIN, 'background');
  }
  return { members, teammates };
}

/** The Team menu's data for a preview state, through the menu's own roster rules. */
export function teamSample(state: TeamPreviewState, nowMs: number): TeamSample {
  const { members, teammates } =
    state === 'long' ? longList(nowMs) : state === 'solo' ? { members: [member(ME, 'USER 9', 'CPT')], teammates: {} } : everyState(nowMs);
  const running = state !== 'not-running';
  const locationsOn = running;
  const rows = rosterRows({ members, teammates, teammatesMissionId: MISSION, missionId: MISSION, myPublicId: ME, nowMs, locationsOn });
  return { rows, me: searchableOf(members[0]), youOn: locationsOn && state !== 'you-off', running, memberCount: members.length, waiting: 0 };
}
