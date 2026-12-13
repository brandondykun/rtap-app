import { TEAM_MENU } from '@/features/live/messages';
import { STALE_AFTER_MS } from '@/features/map/layers/teammate-features';
import { memberName, type Member } from '@/features/sharing/roles';
import { roleOfEntity, teammateSidc, UNIT_TYPES } from '@/features/symbology/presets';
import type { Teammate } from '@/stores/teammates';

/** What the map draws for a teammate: the same states, so the menu and the markers can't disagree. */
export type MarkerState = 'live' | 'background' | 'stale-live' | 'stale-background' | 'none';

export type RosterRow = {
  publicId: string;
  /** What the map labels the marker with. */
  name: string;
  /** Mission rank, or else the account rank. */
  rank: string;
  fullName: string;
  state: MarkerState;
  status: string;
  /** Their role symbol, as other members' maps draw them. */
  sidc: string;
  /** Their role in words ('Medic, leader', 'Leader'), '' with none. */
  roleText: string;
  /** Where they were last seen; null when there is no marker. */
  at: { lat: number; lon: number } | null;
};

export type RosterInput = {
  members: Member[];
  teammates: Record<string, Teammate>;
  /** The mission the positions in `teammates` belong to. */
  teammatesMissionId: string | null;
  missionId: string;
  myPublicId: string | null;
  nowMs: number;
  /** The mission is running and live locations are available. */
  locationsOn: boolean;
};

const GROUP: Record<MarkerState, number> = { live: 0, background: 0, 'stale-live': 1, 'stale-background': 1, none: 2 };

/** What search matches a member by: the name the map shows, their rank (this mission's, else their account's), their full name. */
export type Searchable = { name: string; rank: string; fullName: string };

export function searchableOf(member: Member): Searchable & { publicId: string } {
  return {
    publicId: member.publicId,
    name: memberName(member),
    rank: member.missionRank || member.rank,
    fullName: `${member.firstName} ${member.lastName}`.trim(),
  };
}

/** Whether `query` (trimmed, any case) is in the name, rank or full name. An empty query matches everyone. */
export function matchesQuery(who: Searchable, query: string): boolean {
  const q = query.trim().toLowerCase();
  return !q || [who.name, who.rank, who.fullName].some((s) => s.toLowerCase().includes(q));
}

/** A member's role in words: the role, then ', leader'; 'Leader' alone without one; '' for neither. A role this app doesn't know is none. */
export function roleText(entity: string | null | undefined, leader: boolean | null | undefined): string {
  const role = roleOfEntity(entity);
  const label = role === 'dismounted-unspecified' ? '' : (UNIT_TYPES.find((t) => t.id === role)?.label ?? '');
  if (!leader) return label;
  return label ? `${label}, leader` : 'Leader';
}

/**
 * The You card's second line on Team: your rank (shown apart, in mono) and your role words, "No role" after a rank with
 * no role, or null when neither is set (the card then asks you to add them).
 */
export function youDetail(rank: string, entity: string | null | undefined, leader: boolean | null | undefined): { rank: string | null; rest: string } | null {
  const role = roleText(entity, leader);
  if (rank) return { rank, rest: role || TEAM_MENU.noRole };
  return role ? { rank: null, rest: role } : null;
}

function rowFor(member: Member, teammate: Teammate | undefined, nowMs: number): RosterRow {
  const base = { ...searchableOf(member), sidc: teammateSidc(member.missionRole, member.missionLeader), roleText: roleText(member.missionRole, member.missionLeader) };
  if (!teammate) return { ...base, state: 'none', status: TEAM_MENU.notSharing, at: null };
  const age = Math.max(0, nowMs - teammate.seenAtMs);
  const at = { lat: teammate.lat, lon: teammate.lon };
  const background = teammate.source === 'background';
  if (age > STALE_AFTER_MS) return { ...base, state: background ? 'stale-background' : 'stale-live', status: TEAM_MENU.lastSeen(age, background), at };
  return { ...base, state: background ? 'background' : 'live', status: background ? TEAM_MENU.background : TEAM_MENU.mapOpen, at };
}

/** The other members of the mission with their marker state, ordered: map open and background, last seen, not sharing; by name within each. */
export function rosterRows({ members, teammates, teammatesMissionId, missionId, myPublicId, nowMs, locationsOn }: RosterInput): RosterRow[] {
  const usePositions = locationsOn && teammatesMissionId === missionId;
  return members
    .filter((m) => m.publicId !== myPublicId)
    .map((m) => rowFor(m, usePositions ? teammates[m.publicId] : undefined, nowMs))
    .sort((a, b) => GROUP[a.state] - GROUP[b.state] || a.name.localeCompare(b.name, undefined, { sensitivity: 'base' }));
}

/** Whether the You row says Sharing: locations are available and this mission's switch is on. */
export function youSharing({ locationsOn, switchOn }: { locationsOn: boolean; switchOn: boolean }): boolean {
  return locationsOn && switchOn;
}

/** Rows whose callsign, rank or name contains the query (case-insensitive); an empty query keeps them all. */
export function filterRoster(rows: RosterRow[], query: string): RosterRow[] {
  if (!query.trim()) return rows;
  return rows.filter((r) => matchesQuery(r, query));
}
