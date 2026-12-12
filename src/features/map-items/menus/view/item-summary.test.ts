import { composeSidc } from '@/features/symbology/presets';

import type { MapItemSnapshot } from '../../repository';
import { itemAccessibleTitle, pointSubtitle, ringSummary, unitSubtitle } from './item-summary';

function unit(sidc: string, o: Partial<MapItemSnapshot> = {}): MapItemSnapshot {
  return { id: 'i1', kind: 'point', geometry: '', sidc, style: null, name: 'N', notes: null, elevationM: null, threatRangeM: null, horizontalRangeM: null, verticalRangeFt: null, updatedAt: 0, ...o };
}

describe('unitSubtitle', () => {
  it('joins affiliation, symbol set, type and echelon', () => {
    expect(unitSubtitle(composeSidc('hostile', 'armor', 'platoon'))).toEqual({ affiliation: 'hostile', text: 'Hostile · Land · Armor · Platoon', head: 'Hostile · Land', detail: 'Armor · Platoon' });
  });
  it('leaves out an unspecified type or echelon, and the second line when both are', () => {
    expect(unitSubtitle(composeSidc('friend', 'unspecified'))).toMatchObject({ text: 'Friendly · Land', head: 'Friendly · Land', detail: null });
    expect(unitSubtitle(composeSidc('friend', 'armor')).detail).toBe('Armor');
    expect(unitSubtitle(composeSidc('friend', 'unspecified', 'platoon')).detail).toBe('Platoon');
    expect(unitSubtitle(composeSidc('hostile', 'dismounted-unspecified'))).toMatchObject({ text: 'Hostile · Dismounted', detail: null });
  });
  it('names the set of air and dismounted units (a hostile dismounted frame looks like a land one), with no echelon', () => {
    expect(unitSubtitle(composeSidc('friend', 'air-drone')).text).toBe('Friendly · Air · Drone');
    expect(unitSubtitle(composeSidc('hostile', 'dismounted-medical')).text).toBe('Hostile · Dismounted · Medic');
  });
  it('is Unknown for an unreadable sidc', () => {
    expect(unitSubtitle('nonsense')).toEqual({ affiliation: null, text: 'Unknown', head: 'Unknown', detail: null });
    expect(unitSubtitle(null)).toEqual({ affiliation: null, text: 'Unknown', head: 'Unknown', detail: null });
  });
});

describe('pointSubtitle', () => {
  it('falls back to Unknown', () => expect(pointSubtitle(null)).toBe('Unknown'));
});

describe('ringSummary', () => {
  it('artillery: one ring', () => expect(ringSummary(unit(composeSidc('hostile', 'artillery'), { threatRangeM: 800 }))).toMatchObject({ title: 'RANGE RING', text: '800 m' }));
  it('air defense with both ranges: rings, plural', () =>
    expect(ringSummary(unit(composeSidc('hostile', 'air-defense'), { horizontalRangeM: 1200, verticalRangeFt: 900 }))).toMatchObject({ title: 'RANGE RINGS', text: '↔ 1200 m · ↕ 900 ft' }));
  it('air defense with one range: singular', () => {
    expect(ringSummary(unit(composeSidc('hostile', 'air-defense'), { verticalRangeFt: 900 }))).toMatchObject({ title: 'RANGE RING', text: '↕ 900 ft' });
    expect(ringSummary(unit(composeSidc('hostile', 'air-defense'), { horizontalRangeM: 1200 }))).toMatchObject({ title: 'RANGE RING', text: '↔ 1200 m' });
  });
  it('tags each range with its kind, for its value color (across a distance, up an altitude)', () =>
    expect(ringSummary(unit(composeSidc('hostile', 'air-defense'), { horizontalRangeM: 1200, verticalRangeFt: 900 }))?.parts).toEqual([
      { kind: 'distance', text: '↔ 1200 m' },
      { kind: 'altitude', text: '↕ 900 ft' },
    ]));
  it('nothing set', () => expect(ringSummary(unit(composeSidc('hostile', 'artillery')))).toMatchObject({ title: 'RANGE RING', text: 'No range set — Edit to add' }));
  it('null for non-ring units', () => expect(ringSummary(unit(composeSidc('friend', 'recon'), { threatRangeM: 5 }))).toBeNull());
});

describe('itemAccessibleTitle', () => {
  it('names a unit with its subtitle and hidden state', () => {
    const u = unit(composeSidc('hostile', 'armor', 'platoon'), { name: 'OBJ' });
    expect(itemAccessibleTitle('unit', u, false)).toBe('OBJ, Hostile · Land · Armor · Platoon');
    expect(itemAccessibleTitle('unit', u, true)).toBe('OBJ, Hostile · Land · Armor · Platoon, hidden');
  });
});
