import { TEAM_MENU } from '@/features/live/messages';
import type { Member } from '@/features/sharing/roles';
import type { Teammate } from '@/stores/teammates';

import { filterRoster, matchesQuery, roleText, rosterRows, searchableOf, youDetail, youSharing, type RosterInput } from './roster';

const NOW = 1_000_000;
const member = (publicId: string, over: Partial<Member> = {}): Member => ({
  publicId,
  callsign: publicId.toUpperCase(),
  firstName: '',
  lastName: '',
  rank: '',
  missionCallsign: '',
  missionRank: '',
  missionRole: '',
  missionLeader: false,
  callsignNote: '',
  isOwner: false,
  joinedAt: '',
  ...over,
});
const mate = (publicId: string, over: Partial<Teammate> = {}): Teammate => ({ publicId, lat: 38.9, lon: -77, heading: 90, accuracy: 5, seenAtMs: NOW - 5_000, source: 'live', ...over });
const input = (over: Partial<RosterInput> = {}): RosterInput => ({
  members: [],
  teammates: {},
  teammatesMissionId: 'm1',
  missionId: 'm1',
  myPublicId: 'me',
  nowMs: NOW,
  locationsOn: true,
  ...over,
});

describe('roleText', () => {
  it('names the role, and says leader after it or alone', () => {
    expect(roleText('110102', false)).toBe('Medic');
    expect(roleText('110102', true)).toBe('Medic, leader');
    expect(roleText('', true)).toBe('Leader');
    expect(roleText('', false)).toBe('');
    expect(roleText(null, null)).toBe('');
  });

  it('reads a role this app does not know (from a newer app) as no role', () => {
    expect(roleText('119999', false)).toBe('');
    expect(roleText('119999', true)).toBe('Leader');
  });
});

describe('youDetail: the You card\'s second line', () => {
  it('rank and role, rank and no role, role alone, leader variants, and nothing set', () => {
    expect(youDetail('SPC', '110102', false)).toEqual({ rank: 'SPC', rest: 'Medic' });
    expect(youDetail('SPC', '', false)).toEqual({ rank: 'SPC', rest: 'No role' });
    expect(youDetail('', '110102', false)).toEqual({ rank: null, rest: 'Medic' });
    expect(youDetail('SPC', '110102', true)).toEqual({ rank: 'SPC', rest: 'Medic, leader' });
    expect(youDetail('SPC', '', true)).toEqual({ rank: 'SPC', rest: 'Leader' });
    expect(youDetail('', '', true)).toEqual({ rank: null, rest: 'Leader' });
    expect(youDetail('', '', false)).toBeNull();
  });
});

describe('rosterRows', () => {
  it("carries each member's role symbol and role words", () => {
    const [row] = rosterRows(input({ members: [member('a', { missionRole: '110102', missionLeader: true })] }));
    expect(row).toMatchObject({ sidc: '10032700711101020000', roleText: 'Medic, leader' });
    const [plain] = rosterRows(input({ members: [member('b')] }));
    expect(plain).toMatchObject({ sidc: '10032700000000000000', roleText: '' });
  });

  it('shows a live position as Map open, with where they are', () => {
    const [row] = rosterRows(input({ members: [member('a')], teammates: { a: mate('a') } }));
    expect(row).toMatchObject({ publicId: 'a', state: 'live', status: 'Active · map open', at: { lat: 38.9, lon: -77 } });
  });

  it('shows a background position as Background', () => {
    const [row] = rosterRows(input({ members: [member('a')], teammates: { a: mate('a', { source: 'background' }) } }));
    expect(row).toMatchObject({ state: 'background', status: 'Active · in the background' });
  });

  it('dims a position older than the stale limit and shows its age, keeping where it came from', () => {
    const rows = rosterRows(
      input({
        members: [member('a'), member('b')],
        teammates: { a: mate('a', { seenAtMs: NOW - 61_000 }), b: mate('b', { seenAtMs: NOW - 61_000, source: 'background' }) },
      }),
    );
    expect(rows[0]).toMatchObject({ publicId: 'a', state: 'stale-live', status: 'Last seen 1 min ago · had the map open' });
    expect(rows[1]).toMatchObject({ publicId: 'b', state: 'stale-background', status: 'Last seen 1 min ago · was in the background' });
  });

  it('is not stale at exactly the limit', () => {
    const [row] = rosterRows(input({ members: [member('a')], teammates: { a: mate('a', { seenAtMs: NOW - 60_000 }) } }));
    expect(row.state).toBe('live');
  });

  it('shows Not sharing, with no position, when there is none', () => {
    const [row] = rosterRows(input({ members: [member('a')] }));
    expect(row).toMatchObject({ state: 'none', status: 'Not sharing their location', at: null });
  });

  it('shows everyone as not sharing when locations are off', () => {
    const [row] = rosterRows(input({ members: [member('a')], teammates: { a: mate('a') }, locationsOn: false }));
    expect(row).toMatchObject({ state: 'none', at: null });
  });

  it('ignores positions that belong to another mission', () => {
    const [row] = rosterRows(input({ members: [member('a')], teammates: { a: mate('a') }, teammatesMissionId: 'other' }));
    expect(row.state).toBe('none');
  });

  it('leaves out my own row and positions with no member row', () => {
    const rows = rosterRows(input({ members: [member('me'), member('a')], teammates: { me: mate('me'), a: mate('a'), ghost: mate('ghost') } }));
    expect(rows.map((r) => r.publicId)).toEqual(['a']);
  });

  it('names the row as the map does and carries rank and full name', () => {
    const rows = rosterRows(
      input({
        members: [member('a', { callsign: 'HAWK 2', firstName: 'Ann', lastName: 'Lee', rank: 'CPL', missionRank: 'SGT' }), member('b', { callsign: '', rank: 'CPL' })],
      }),
    );
    expect(rows.find((r) => r.publicId === 'a')).toMatchObject({ name: 'HAWK 2', rank: 'SGT', fullName: 'Ann Lee' });
    expect(rows.find((r) => r.publicId === 'b')).toMatchObject({ name: 'b', rank: 'CPL', fullName: '' });
  });

  it('orders map open and background, then last seen, then not sharing, alphabetically within each', () => {
    const rows = rosterRows(
      input({
        members: [member('n1', { callsign: 'zulu' }), member('s1', { callsign: 'Bravo' }), member('l1', { callsign: 'Yankee' }), member('b1', { callsign: 'alpha' }), member('n2', { callsign: 'Echo' }), member('l2', { callsign: 'Charlie' })],
        teammates: {
          s1: mate('s1', { seenAtMs: NOW - 120_000 }),
          l1: mate('l1'),
          b1: mate('b1', { source: 'background' }),
          l2: mate('l2'),
        },
      }),
    );
    expect(rows.map((r) => r.name)).toEqual(['alpha', 'Charlie', 'Yankee', 'Bravo', 'Echo', 'zulu']);
  });
});

describe('youSharing', () => {
  it('is true only when locations are on and the switch is on', () => {
    expect(youSharing({ locationsOn: true, switchOn: true })).toBe(true);
    expect(youSharing({ locationsOn: true, switchOn: false })).toBe(false);
    expect(youSharing({ locationsOn: false, switchOn: true })).toBe(false);
  });
});

describe('filterRoster', () => {
  const rows = rosterRows(
    input({
      members: [member('a', { callsign: 'HAWK 2', rank: 'SGT', firstName: 'Ann', lastName: 'Lee' }), member('b', { callsign: 'OWL', rank: 'CPL', firstName: 'Bo', lastName: 'Kim' })],
    }),
  );

  it('matches the callsign, ignoring case and surrounding spaces', () => {
    expect(filterRoster(rows, '  hawk ').map((r) => r.publicId)).toEqual(['a']);
  });
  it('matches the rank', () => {
    expect(filterRoster(rows, 'sgt').map((r) => r.publicId)).toEqual(['a']);
  });
  it('matches a first name', () => {
    expect(filterRoster(rows, 'bo').map((r) => r.publicId)).toEqual(['b']);
  });
  it('returns everyone, in order, for an empty query', () => {
    expect(filterRoster(rows, '')).toEqual(rows);
    expect(filterRoster(rows, '   ')).toEqual(rows);
  });
  it('returns nothing when nothing matches', () => {
    expect(filterRoster(rows, 'zzz')).toEqual([]);
  });
});

describe('matchesQuery', () => {
  const who = { name: 'ME-SIX', rank: 'CPT', fullName: 'Pat Doe' };
  it('matches the name, rank or full name, trimmed and in any case', () => {
    expect(matchesQuery(who, ' six ')).toBe(true);
    expect(matchesQuery(who, 'cpt')).toBe(true);
    expect(matchesQuery(who, 'doe')).toBe(true);
    expect(matchesQuery(who, 'sgt')).toBe(false);
  });
  it('matches everyone with an empty query', () => {
    expect(matchesQuery(who, '  ')).toBe(true);
  });
});

describe('searchableOf', () => {
  it("takes the map's name, the mission rank before the account's, and the full name", () => {
    const m = { publicId: 'p', callsign: 'HAWK', firstName: 'Pat', lastName: 'Doe', rank: 'SGT', missionCallsign: '', missionRank: 'SSG', missionRole: '', missionLeader: false, callsignNote: '' as const, isOwner: false, joinedAt: '' };
    expect(searchableOf(m)).toEqual({ publicId: 'p', name: 'HAWK', rank: 'SSG', fullName: 'Pat Doe' });
  });
});

describe('TEAM_MENU.lastSeen', () => {
  it('says how long ago in minutes under an hour, then hours and minutes', () => {
    expect(TEAM_MENU.lastSeen(61_000, false)).toBe('Last seen 1 min ago · had the map open');
    expect(TEAM_MENU.lastSeen(59 * 60_000 + 59_000, true)).toBe('Last seen 59 min ago · was in the background');
    expect(TEAM_MENU.lastSeen(60 * 60_000, false)).toBe('Last seen 1 hr ago · had the map open');
    expect(TEAM_MENU.lastSeen(80 * 60_000 + 30_000, true)).toBe('Last seen 1 hr 20 min ago · was in the background');
    expect(TEAM_MENU.lastSeen(5 * 3_600_000, false)).toBe('Last seen 5 hr ago · had the map open');
  });
});
