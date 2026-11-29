import { describe, expect, it } from '@jest/globals';

import { dayLabel, describe as describeEntry, groupRows, GROUP_WINDOW_MS, HISTORY_PAGE, mergeEntries, rowTime, timeAgo, withDays, type HistoryEntry } from './rows';

const UNIT_SIDC = '10031000001211000000';
const POINT_SIDC = 'GFGPGPPK------X';

function entry(over: Partial<HistoryEntry> = {}): HistoryEntry {
  return {
    key: 'k1',
    source: 'server',
    self: false,
    callsign: 'VIPER 1',
    missionId: 'm1',
    subject: 'map_item',
    subjectId: 'i1',
    action: 'created',
    fields: [],
    values: {},
    subjectName: 'Alpha Platoon',
    itemKind: 'point',
    sidc: UNIT_SIDC,
    at: 1_000_000,
    ...over,
  };
}

const text = (over: Partial<HistoryEntry>) => describeEntry(entry(over)).text;

describe('constants', () => {
  it('exports the window and page size', () => {
    expect(GROUP_WINDOW_MS).toBe(600_000);
    expect(HISTORY_PAGE).toBe(50);
  });
});

describe('describe', () => {
  it('names the actor', () => {
    expect(describeEntry(entry({ self: true })).actor).toBe('You');
    expect(describeEntry(entry({ callsign: 'VIPER 1' })).actor).toBe('VIPER 1');
    expect(describeEntry(entry({ callsign: '' })).actor).toBe('Someone');
  });

  it('describes items', () => {
    expect(text({})).toBe('added Alpha Platoon');
    expect(text({ subjectName: '' })).toBe('added a unit');
    expect(text({ action: 'deleted', subjectName: 'Bridge', sidc: POINT_SIDC })).toBe('deleted Bridge');
    expect(text({ action: 'updated', fields: ['geometry'] })).toBe('moved Alpha Platoon');
    expect(text({ action: 'updated', subjectName: '', fields: ['name'], values: { name: 'Bravo 2' } })).toBe('renamed a unit to Bravo 2');
    expect(text({ action: 'updated', subjectName: 'Bridge', fields: ['notes'] })).toBe('edited notes on Bridge');
    expect(text({ action: 'updated', fields: ['sidc'] })).toBe('changed Alpha Platoon');
  });

  it('a rename reads the old name and the new one (an update keeps the name from before the change)', () => {
    expect(text({ action: 'updated', subjectName: 'Alpha', fields: ['name'], values: { name: 'Bravo 2' } })).toBe('renamed Alpha to Bravo 2');
  });

  it('a rename with no old name, or one recorded with the new name, reads the kind', () => {
    expect(text({ action: 'updated', subjectName: 'Bravo 2', fields: ['name'], values: { name: 'Bravo 2' } })).toBe('renamed a unit to Bravo 2');
    expect(text({ action: 'updated', subjectName: '', itemKind: 'line', sidc: null, fields: ['name'], values: { name: 'PL Red' } })).toBe(
      'renamed a line to PL Red',
    );
  });

  it('an item with no kind anywhere reads as an item, with the neutral category', () => {
    const gone = { subjectName: '', itemKind: null, sidc: null };
    expect(text({ ...gone, action: 'deleted' })).toBe('deleted an item');
    expect(groupRows([entry({ ...gone, action: 'deleted' })])[0].category).toBe('item');
    expect(text({ ...gone, subject: 'map_item_overlay', action: 'deleted' })).toBe('removed an item from an overlay');
  });

  it('prefers position, then name, then notes', () => {
    expect(text({ action: 'updated', fields: ['name', 'geometry'] })).toBe('moved Alpha Platoon');
    expect(text({ action: 'updated', fields: ['notes', 'name'], values: { name: 'X' } })).toBe('renamed Alpha Platoon to X');
    expect(text({ action: 'updated', fields: ['sidc', 'notes'] })).toBe('edited notes on Alpha Platoon');
  });

  it('describes overlays', () => {
    const o = { subject: 'overlay' as const, subjectName: 'Fires', itemKind: null, sidc: null };
    expect(text({ ...o })).toBe('added the overlay Fires');
    expect(text({ ...o, action: 'updated', fields: ['name'], values: { name: 'Fires 2' } })).toBe('renamed the overlay Fires to Fires 2');
    expect(text({ ...o, subjectName: 'Fires 2', action: 'updated', fields: ['name'], values: { name: 'Fires 2' } })).toBe('renamed the overlay to Fires 2');
    expect(text({ ...o, action: 'deleted' })).toBe('deleted the overlay Fires');
  });

  it('describes links', () => {
    const l = { subject: 'map_item_overlay' as const, subjectName: 'Alpha Platoon → Fires' };
    expect(text({ ...l })).toBe('added Alpha Platoon to Fires');
    expect(text({ ...l, action: 'deleted' })).toBe('removed Alpha Platoon from Fires');
    expect(text({ subject: 'map_item_overlay', subjectName: ' → Fires', sidc: POINT_SIDC })).toBe('added a point to Fires');
  });

  it('a link with no overlay name reads "an overlay", with no trailing preposition', () => {
    const l = { subject: 'map_item_overlay' as const, subjectName: '' };
    expect(text({ ...l, action: 'deleted' })).toBe('removed a unit from an overlay');
    expect(text({ ...l })).toBe('added a unit to an overlay');
    expect(text({ ...l, subjectName: 'Alpha → ', action: 'deleted' })).toBe('removed Alpha from an overlay');
  });

  it('describes the mission', () => {
    const m = { subject: 'mission' as const, itemKind: null, sidc: null };
    expect(text({ ...m, subjectName: 'Op' })).toBe('created the mission');
    expect(text({ ...m, subjectName: 'Op 1', action: 'updated', fields: ['name'], values: { name: 'Op Iron' } })).toBe('renamed the mission Op 1 to Op Iron');
    expect(text({ ...m, subjectName: '', action: 'updated', fields: ['name'], values: { name: 'Op Iron' } })).toBe('renamed the mission to Op Iron');
    expect(text({ ...m, action: 'deleted' })).toBe('deleted the mission');
  });
});

describe('sentence pieces', () => {
  const parts = (over: Partial<HistoryEntry>) => describeEntry(entry(over)).parts;

  it('draws item names as names and overlays as tags', () => {
    expect(parts({ subject: 'map_item_overlay', subjectName: 'FRD-12 → Friendly' })).toEqual([
      { text: 'added', style: 'plain' },
      { text: 'FRD-12', style: 'name' },
      { text: 'to', style: 'plain' },
      { text: 'Friendly', style: 'overlay' },
    ]);
  });

  it('strikes out the old name and marks the new one as the thing it names', () => {
    const o = { subject: 'overlay' as const, subjectName: 'Friendlyy', action: 'updated' as const, fields: ['name'], values: { name: 'Friendlyy overlay' } };
    expect(parts(o)).toEqual([
      { text: 'renamed the overlay', style: 'plain' },
      { text: 'Friendlyy', style: 'old' },
      { text: 'to', style: 'plain' },
      { text: 'Friendlyy overlay', style: 'overlay' },
    ]);
    expect(parts({ subjectName: 'Alpha', action: 'updated', fields: ['name'], values: { name: 'Bravo' } }).map((p) => p.style)).toEqual(['plain', 'old', 'plain', 'name']);
    expect(parts({ subject: 'mission', subjectName: 'Op 1', action: 'updated', fields: ['name'], values: { name: 'Op Iron' } }).at(-1)).toEqual({ text: 'Op Iron', style: 'strong' });
  });

  it('writes an unnamed item as its kind, plainly', () => {
    expect(parts({ subjectName: '' })).toEqual([
      { text: 'added', style: 'plain' },
      { text: 'a unit', style: 'plain' },
    ]);
  });
});

describe('groupRows', () => {
  const move = (n: number, over: Partial<HistoryEntry> = {}) =>
    entry({ key: `m${n}`, action: 'updated', fields: ['geometry'], at: 10_000_000 - n * 180_000, ...over });

  it('groups moves close together', () => {
    const rows = groupRows([move(0), move(1), move(2), move(3)]);
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({ count: 4, text: 'moved Alpha Platoon', actor: 'VIPER 1', self: false, at: move(0).at, key: 'm0', waiting: false, category: 'unit', affiliation: 'friend' });
  });

  it('keeps each rename as its own row, so every name it had shows', () => {
    const rename = (n: number, from: string, name: string) =>
      entry({ key: `r${n}`, subject: 'overlay', subjectId: 'o1', subjectName: from, action: 'updated', fields: ['name'], values: { name }, at: 10_000_000 - n * 60_000 });
    const rows = groupRows([rename(0, 'Friendly overlay', 'Friendlyy overlay'), rename(1, 'Friendly', 'Friendly overlay')]);
    expect(rows.map((r) => [r.text, r.count])).toEqual([
      ['renamed the overlay Friendly overlay to Friendlyy overlay', 1],
      ['renamed the overlay Friendly to Friendly overlay', 1],
    ]);
  });

  it("gives a unit's affiliation, and none for other kinds", () => {
    expect(groupRows([entry({ sidc: '10061000001211000000' })])[0].affiliation).toBe('hostile');
    expect(groupRows([entry({ itemKind: 'point', sidc: POINT_SIDC })])[0].affiliation).toBeNull();
    expect(groupRows([entry({ subject: 'overlay', sidc: null, itemKind: null })])[0].affiliation).toBeNull();
  });

  it('splits when more than the window apart', () => {
    const rows = groupRows([move(0), move(0, { key: 'x', at: move(0).at - 11 * 60_000 })]);
    expect(rows).toHaveLength(2);
    expect(rows.every((r) => r.count === 1)).toBe(true);
  });

  it('groups at exactly the window apart, not a millisecond more', () => {
    expect(groupRows([move(0), move(0, { key: 'x', at: move(0).at - GROUP_WINDOW_MS })])).toHaveLength(1);
    expect(groupRows([move(0), move(0, { key: 'x', at: move(0).at - GROUP_WINDOW_MS - 1 })])).toHaveLength(2);
  });

  it("keeps the newest server event number of someone else's in a row, never your own", () => {
    const rows = groupRows([move(0, { seq: 7 }), move(1, { seq: 9 }), move(2, { seq: 3 })]);
    expect(rows[0].newestSeq).toBe(9);
    expect(groupRows([move(0, { self: true, seq: 12 })])[0].newestSeq).toBeNull();
    expect(groupRows([move(0, { source: 'device' })])[0].newestSeq).toBeNull();
  });

  it('does not group waiting with uploaded', () => {
    expect(groupRows([move(0, { source: 'queue' }), move(1)])).toHaveLength(2);
    const rows = groupRows([move(0, { source: 'queue' }), move(1, { source: 'queue' })]);
    expect(rows).toHaveLength(1);
    expect(rows[0].waiting).toBe(true);
  });

  it('does not group different actors, subjects or verbs', () => {
    expect(groupRows([move(0), move(1, { callsign: 'OTHER' })])).toHaveLength(2);
    expect(groupRows([move(0), move(1, { subjectId: 'i2' })])).toHaveLength(2);
    expect(groupRows([move(0), move(1, { fields: ['notes'] })])).toHaveLength(2);
  });

  it('categorises rows', () => {
    expect(groupRows([entry({ subject: 'overlay', itemKind: null, sidc: null })])[0].category).toBe('overlay');
    expect(groupRows([entry({ subject: 'mission', itemKind: null, sidc: null })])[0].category).toBe('mission');
    expect(groupRows([entry({ sidc: POINT_SIDC })])[0].category).toBe('point');
  });
});

describe('mergeEntries', () => {
  it('hides the first copy\'s added events', () => {
    const server = [entry({ key: 's1', self: true, subjectId: 'a', action: 'created', at: 5 }), entry({ key: 's2', self: false, subjectId: 'a', action: 'created', at: 6 })];
    const device = [entry({ key: 'd1', source: 'device', self: true, subjectId: 'a', action: 'created', at: 4 })];
    expect(mergeEntries(server, [], device).map((e) => e.key)).toEqual(['s2', 'd1']);
  });

  it('shows a device entry matching a server entry once', () => {
    const server = [entry({ key: 's', at: 9, action: 'updated', fields: ['name'] })];
    const device = [entry({ key: 'd', source: 'device', at: 9, action: 'updated', fields: ['name'] })];
    expect(mergeEntries(server, [], device).map((e) => e.key)).toEqual(['s']);
  });

  it('keeps the device added entry when the hidden first-copy added shares its time', () => {
    const server = [entry({ key: 's1', self: true, subjectId: 'a', action: 'created', at: 5 })];
    const device = [entry({ key: 'd1', source: 'device', self: true, subjectId: 'a', action: 'created', at: 5 })];
    expect(mergeEntries(server, [], device).map((e) => e.key)).toEqual(['d1']);
  });

  it('sorts newest first, ties by key', () => {
    const q = [entry({ key: 'b', source: 'queue', subjectId: 'x', at: 5 }), entry({ key: 'a', source: 'queue', subjectId: 'y', at: 5 })];
    const s = [entry({ key: 'c', subjectId: 'z', at: 7 })];
    expect(mergeEntries(s, q, []).map((e) => e.key)).toEqual(['c', 'a', 'b']);
  });
});

describe('timeAgo', () => {
  const now = new Date(2026, 11, 7, 15, 0, 0).getTime();
  it('reads relative times', () => {
    expect(timeAgo(now - 30_000, now)).toBe('just now');
    expect(timeAgo(now - 2 * 60_000, now)).toBe('2 min ago');
    expect(timeAgo(now - 3 * 3_600_000, now)).toBe('3 h ago');
  });
  it('reads older times as a local date', () => {
    expect(timeAgo(new Date(2026, 11, 7, 14, 5).getTime() - 2 * 86_400_000 + 0, now)).toBe('5 Dec, 14:05');
    expect(timeAgo(new Date(2026, 11, 7, 14, 5).getTime() - 86_400_000 * 0 - 25 * 3_600_000, now)).toMatch(/^\d{1,2} \w{3}, \d{2}:\d{2}$/);
    expect(timeAgo(new Date(2026, 0, 7, 4, 5).getTime(), now)).toBe('7 Jan, 04:05');
  });
  it('reads future times as just now', () => {
    expect(timeAgo(now + 60_000, now)).toBe('just now');
  });
});

describe('days', () => {
  const now = new Date(2026, 10, 24, 15, 30).getTime();

  it('heads days Today, Yesterday, then by date (with the year when not this one)', () => {
    expect(dayLabel(new Date(2026, 10, 24, 0, 1).getTime(), now)).toBe('Today');
    expect(dayLabel(new Date(2026, 10, 23, 23, 59).getTime(), now)).toBe('Yesterday');
    expect(dayLabel(new Date(2026, 10, 17, 9, 0).getTime(), now)).toBe('17 Nov');
    expect(dayLabel(new Date(2025, 11, 30, 9, 0).getTime(), now)).toBe('30 Dec 2025');
  });

  it("times today's rows from now and earlier days' by the clock", () => {
    expect(rowTime(now - 12 * 60_000, now)).toBe('12 min ago');
    expect(rowTime(new Date(2026, 10, 23, 19, 1).getTime(), now)).toBe('19:01');
    // Just before midnight, seen just after: still minutes ago.
    expect(rowTime(new Date(2026, 10, 23, 23, 58).getTime(), new Date(2026, 10, 24, 0, 1).getTime())).toBe('3 min ago');
  });

  it("puts a heading before each day's first row", () => {
    const at = (d: number, h: number) => new Date(2026, 10, d, h).getTime();
    const rows = groupRows([entry({ key: 'a', at: at(24, 14) }), entry({ key: 'b', subjectId: 'i2', at: at(24, 9) }), entry({ key: 'c', subjectId: 'i3', at: at(17, 9) })]);
    expect(withDays(rows, now).map((i) => (i.type === 'day' ? i.label : i.key))).toEqual(['Today', 'a', 'b', '17 Nov', 'c']);
  });
});

describe('member events', () => {
  const member = (action: HistoryEntry['action'], over: Partial<HistoryEntry> = {}) =>
    entry({ subject: 'member', subjectId: 'HAWK-2345', action, subjectName: 'HAWK', itemKind: null, sidc: null, ...over });

  it('says who joined, left, was removed or force removed, deleted their account, or changed their callsign', () => {
    expect(describeEntry(member('joined', { callsign: 'HAWK' }))).toMatchObject({ actor: 'HAWK', text: 'joined the mission' });
    expect(describeEntry(member('left', { callsign: 'HAWK' }))).toMatchObject({ actor: 'HAWK', text: 'left the mission' });
    expect(describeEntry(member('removed', { callsign: 'RAVEN' }))).toMatchObject({ actor: 'RAVEN', text: 'removed HAWK' });
    expect(describeEntry(member('force_removed', { callsign: 'RAVEN' }))).toMatchObject({ actor: 'RAVEN', text: 'force removed HAWK from the mission' });
    expect(describeEntry(member('account_deleted', { callsign: 'HAWK' }))).toMatchObject({ actor: 'HAWK', text: 'deleted their account and left the mission' });
    expect(describeEntry(member('callsign_changed', { callsign: 'VIPER', fields: ['callsign'], values: { callsign: 'VIPER' } }))).toMatchObject({
      actor: 'VIPER',
      text: 'changed callsign from HAWK to VIPER',
    });
  });

  it('an automatic numbering is told by the old callsign, as the actor', () => {
    const numbered = member('callsign_changed', { callsign: 'HAWK 2', subjectName: 'HAWK', fields: ['callsign'], values: { callsign: 'HAWK 2', note: 'numbered' } });
    const d = describeEntry(numbered);
    expect(d).toMatchObject({ actor: 'HAWK', text: 'is now HAWK 2 here: the callsign HAWK was already taken' });
    expect(d.parts).toEqual([
      { text: 'is now', style: 'plain' },
      { text: 'HAWK 2', style: 'name' },
      { text: 'here: the callsign HAWK was already taken', style: 'plain' },
    ]);
    expect(groupRows([numbered])[0]).toMatchObject({ actor: 'HAWK', text: 'is now HAWK 2 here: the callsign HAWK was already taken' });
    const mine = describeEntry({ ...numbered, self: true });
    expect(mine).toMatchObject({ actor: 'You', text: 'are now HAWK 2 here: the callsign HAWK was already taken' });
    expect(mine.parts[1]).toEqual({ text: 'HAWK 2', style: 'name' });
  });

  it('draws callsigns in mono like the map, and the old callsign struck through', () => {
    expect(describeEntry(member('removed', { callsign: 'RAVEN' })).parts).toEqual([
      { text: 'removed', style: 'plain' },
      { text: 'HAWK', style: 'name' },
    ]);
    expect(describeEntry(member('callsign_changed', { callsign: 'VIPER', values: { callsign: 'VIPER' } })).parts).toEqual([
      { text: 'changed callsign from', style: 'plain' },
      { text: 'HAWK', style: 'old' },
      { text: 'to', style: 'plain' },
      { text: 'VIPER', style: 'name' },
    ]);
  });

  it('a removed member with no callsign on record is "a member"', () => {
    expect(text({ subject: 'member', action: 'removed', subjectName: '', itemKind: null, sidc: null })).toBe('removed a member');
  });

  it('are member rows, and never group with one another', () => {
    const rows = groupRows([member('callsign_changed', { key: 'a', at: 2000, values: { callsign: 'B' } }), member('callsign_changed', { key: 'b', at: 1000, values: { callsign: 'A' } })]);
    expect(rows).toHaveLength(2);
    expect(rows[0]).toMatchObject({ category: 'member', affiliation: null, subject: 'member', count: 1 });
  });
});
