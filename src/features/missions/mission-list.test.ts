import { filterMissions, formatMissionTotals, mgrsSquare, pinnedMission, sortMissions } from './mission-list';
import type { MissionSummary } from './repository';

const m = (id: string, name: string, lastOpenedAt: number | null): MissionSummary => ({ id, name, createdAt: 0, lastOpenedAt, camera: null, snapshot: null });

const alpha = m('a', 'alpha', 100);
const bravo = m('b', 'Bravo', 300);
const charlie = m('c', 'charlie', null);
const delta = m('d', 'Delta', null);
const list = [alpha, bravo, charlie, delta];
const ids = (l: MissionSummary[]) => l.map((x) => x.id);

describe('sortMissions', () => {
  it('Recent: last opened first, never opened last by name', () => {
    expect(ids(sortMissions(list, 'recent'))).toEqual(['b', 'a', 'c', 'd']);
  });
  it('Oldest: earliest opened first, never opened still last by name', () => {
    expect(ids(sortMissions(list, 'oldest'))).toEqual(['a', 'b', 'c', 'd']);
  });
});

describe('filterMissions', () => {
  it('matches names case-insensitively and ignores surrounding space', () => {
    expect(ids(filterMissions(list, '  BRA '))).toEqual(['b']);
  });
  it('lists every mission for a blank or whitespace query', () => {
    expect(filterMissions(list, '   ')).toHaveLength(4);
  });
});

describe('pinnedMission', () => {
  it('is the most recently opened, or null when none was opened', () => {
    expect(pinnedMission(list)?.id).toBe('b');
    expect(pinnedMission([charlie, delta])).toBeNull();
  });
});

describe('labels', () => {
  it('mgrsSquare gives zone, band and 100 km square', () => {
    expect(mgrsSquare({ lat: 38.8977, lon: -77.0365 })).toBe('18S UJ');
    expect(mgrsSquare({ lat: 89, lon: 0 })).toBeNull();
  });
  it('formatMissionTotals uses singular forms for one', () => {
    expect(formatMissionTotals(3)).toBe('3 missions');
    expect(formatMissionTotals(1)).toBe('1 mission');
  });
});
