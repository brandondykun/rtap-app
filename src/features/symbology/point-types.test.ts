import { drawSidcFor, LANDING_ZONE_SIDC, POINT_SIDCS, POINT_TYPES, pointTypeForSidc, pointTypePrefix, sidcForPointType } from './point-types';

describe('point types', () => {
  it('uses the 2525C codes for the movement, fires, support and obstacle points', () => {
    expect(sidcForPointType('contact-point')).toBe('GFGPGPPC------X');
    expect(sidcForPointType('passage-point')).toBe('GFGPGPPP------X');
    expect(sidcForPointType('traffic-control-post')).toBe('GFSPPO--------X');
    expect(sidcForPointType('firing-point')).toBe('GFFPPCB-------X');
    expect(sidcForPointType('supply-point')).toBe('GFSPPSZ-------X');
    expect(sidcForPointType('ammunition-supply-point')).toBe('GFSPPAS-------X');
    expect(sidcForPointType('ambulance-exchange-point')).toBe('GFSPPX--------X');
    expect(sidcForPointType('mine')).toBe('GFMPOMU-------X');
  });


  it('has the agreed types with their prefixes', () => {
    expect(POINT_TYPES.map((t) => [t.id, t.prefix])).toEqual([
      ['checkpoint', 'CP'],
      ['observation-post', 'OP'],
      ['landing-zone', 'LZ'],
      ['start-point', 'SP'],
      ['release-point', 'RP'],
      ['rally-point', 'RLY'],
      ['linkup-point', 'LU'],
      ['target-reference-point', 'TRP'],
      ['target', 'TGT'],
      ['coordination-point', 'CRD'],
      ['decision-point', 'DP'],
      ['waypoint', 'WP'],
      ['casualty-collection-point', 'CCP'],
      ['combat-outpost', 'COP'],
      ['forward-observer-position', 'FO'],
      ['key-terrain', 'KT'],
      ['contact-point', 'CTP'],
      ['passage-point', 'PP'],
      ['traffic-control-post', 'TCP'],
      ['firing-point', 'FP'],
      ['supply-point', 'SUP'],
      ['ammunition-supply-point', 'ASP'],
      ['ambulance-exchange-point', 'AXP'],
      ['mine', 'MINE'],
    ]);
  });

  it('round-trips every type through its SIDC', () => {
    for (const t of POINT_TYPES) {
      expect(sidcForPointType(t.id)).toBe(t.sidc);
      expect(pointTypeForSidc(t.sidc)).toBe(t.id);
      expect(pointTypePrefix(t.id)).toBe(t.prefix);
    }
    expect(new Set(POINT_SIDCS).size).toBe(POINT_TYPES.length);
    expect(LANDING_ZONE_SIDC).toBe('GFGPAAL-------X');
  });

  it('returns null for unit or unknown codes', () => {
    expect(pointTypeForSidc('SHGPUCI--------')).toBeNull();
    expect(pointTypeForSidc(null)).toBeNull();
    expect(pointTypeForSidc('nonsense')).toBeNull();
  });

  it('draws an artillery target with the TRP graphic for now', () => {
    const target = POINT_TYPES.find((t) => t.id === 'target')!;
    expect(target).toMatchObject({ label: 'Target', prefix: 'TGT', sidc: 'GFFPPTS-------X' });
    expect(drawSidcFor(target)).toBe('GFGPDPT-------X');
    expect(drawSidcFor(POINT_TYPES[0])).toBe(POINT_TYPES[0].sidc);
  });
});
