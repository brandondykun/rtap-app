import ms from 'milsymbol';

import {
  AFFILIATIONS,
  DEFAULT_SIDC,
  DISMOUNTED_ROLES,
  ECHELONS,
  PRESET_SIDCS,
  UNIT_TYPES,
  affiliationOf,
  composeSidc,
  decomposeSidc,
  entityOfRole,
  roleOfEntity,
  symbolSetOf,
  teammateSidc,
} from './presets';

describe('SIDC presets (MIL-STD-2525C)', () => {
  it.each([
    ['hostile', 'infantry', 'SHGPUCI--------'],
    ['friend', 'recon', 'SFGPUCR--------'],
    ['neutral', 'armor', 'SNGPUCA--------'],
    ['unknown', 'unspecified', 'SUGPU----------'],
    ['friend', 'medical', 'SFGPUSM--------'],
    ['hostile', 'engineer', 'SHGPUCE--------'],
    ['friend', 'artillery', 'SFGPUCF--------'],
    ['hostile', 'air-defense', 'SHGPUCD--------'],
  ] as const)('%s %s → %s', (affiliation, unitType, sidc) => {
    expect(composeSidc(affiliation, unitType)).toBe(sidc);
    expect(composeSidc(affiliation, unitType)).toHaveLength(15);
  });

  it('round-trips every type, affiliation and echelon (land; other sets have no echelon)', () => {
    for (const a of AFFILIATIONS) {
      for (const t of UNIT_TYPES) {
        for (const e of ECHELONS) {
          const sidc = composeSidc(a, t.id, e.id);
          expect(decomposeSidc(sidc)).toEqual({ affiliation: a, unitType: t.id, echelon: t.set === 'land' ? e.id : 'unspecified' });
          expect(affiliationOf(sidc)).toBe(a);
        }
      }
    }
  });

  it.each([
    ['friend', 'field-artillery-observer', 'squad', '10031000121304000000'],
    ['hostile', 'joint-fire-support', 'platoon', '10061000141305000000'],
    ['neutral', 'sniper', 'unspecified', '10041000001215000000'],
    ['unknown', 'sniper', 'division', '10011000211215000000'],
    ['friend', 'sniper', 'command', '10031000261215000000'],
  ] as const)('gives a type 2525C lacks a 2525D land unit SIDC: %s %s %s → %s', (affiliation, unitType, echelon, sidc) => {
    expect(composeSidc(affiliation, unitType, echelon)).toBe(sidc);
  });

  it('reads no 2525D code but a present land unit of a type it offers', () => {
    expect(decomposeSidc('10031000121304000000')).not.toBeNull();
    expect(decomposeSidc('10032500001321000000')).toBeNull(); // key terrain: a control measure
    expect(decomposeSidc('10031010121304000000')).toBeNull(); // planned, not present
    expect(decomposeSidc('10031000121211000000')).toBeNull(); // 2525D infantry: offered as 2525C
  });

  it('returns null for unknown codes', () => {
    expect(decomposeSidc('SFGPEVAT-------')).toBeNull();
    expect(decomposeSidc('nope')).toBeNull();
  });

  it('lists 240 unique presets (60 types × 4 affiliations) including the default', () => {
    expect(new Set(PRESET_SIDCS).size).toBe(240);
    expect(PRESET_SIDCS).toContain(DEFAULT_SIDC);
  });

  it('offers Artillery and Air defense', () => {
    expect(UNIT_TYPES.map((t) => t.label)).toEqual(expect.arrayContaining(['Artillery', 'Air defense']));
  });
});

describe('echelon', () => {
  it('lists Unspecified then Team up to Command with their 2525C codes', () => {
    expect(ECHELONS.map((e) => [e.id, e.label, e.code])).toEqual([
      ['unspecified', 'Unspecified', '--'],
      ['team', 'Team', '-A'],
      ['squad', 'Squad', '-B'],
      ['section', 'Section', '-C'],
      ['platoon', 'Platoon', '-D'],
      ['company', 'Company', '-E'],
      ['battalion', 'Battalion', '-F'],
      ['regiment', 'Regiment', '-G'],
      ['brigade', 'Brigade', '-H'],
      ['division', 'Division', '-I'],
      ['corps', 'Corps/MEF', '-J'],
      ['army', 'Army', '-K'],
      ['army-group', 'Army Group/Front', '-L'],
      ['region', 'Region/Theater', '-M'],
      ['command', 'Command', '-N'],
    ]);
  });

  it('puts the echelon in positions 11-12 and defaults to unspecified', () => {
    expect(composeSidc('friend', 'infantry', 'company')).toBe('SFGPUCI----E---');
    expect(composeSidc('hostile', 'armor')).toBe('SHGPUCA--------');
  });

  it('round-trips every echelon and reads stored SIDCs without one as unspecified', () => {
    for (const e of ECHELONS) expect(decomposeSidc(composeSidc('neutral', 'recon', e.id))).toEqual({ affiliation: 'neutral', unitType: 'recon', echelon: e.id });
    expect(decomposeSidc('SUGPU----------')).toEqual({ affiliation: 'unknown', unitType: 'unspecified', echelon: 'unspecified' });
  });

  it('does not read an echelon it does not offer (a mobility amplifier): the unit keeps its code; rejects non-unit codes', () => {
    expect(decomposeSidc('SFGPUCI---MO---')).toBeNull();
    expect(decomposeSidc('GFGPGPPK------X')).toBeNull();
    expect(decomposeSidc('SFGPUCI')).toBeNull();
  });
});

describe('air and dismounted individual units (2525D)', () => {
  it('composes air and dismounted units as 2525D codes', () => {
    expect(composeSidc('friend', 'air-rotary-wing')).toBe('10030100001102000000');
    // No echelon for these sets, whatever the draft holds.
    expect(composeSidc('hostile', 'dismounted-sniper', 'platoon')).toBe('10062700001102090000');
  });

  it('round-trips every unit type in every affiliation', () => {
    for (const t of UNIT_TYPES) for (const a of AFFILIATIONS) expect(decomposeSidc(composeSidc(a, t.id))).toMatchObject({ affiliation: a, unitType: t.id });
  });

  it('every composed unit code is valid to milsymbol', () => {
    for (const t of UNIT_TYPES) for (const a of AFFILIATIONS) expect([t.id, new ms.Symbol(composeSidc(a, t.id)).isValid()]).toEqual([t.id, true]);
  });

  it('does not decode air or dismounted codes it would not write', () => {
    expect(decomposeSidc('10030100141102000000')).toBeNull(); // an echelon
    expect(decomposeSidc('10030100001102000001')).toBeNull(); // a modifier
  });

  it("knows each type's set", () => {
    expect(symbolSetOf('armor')).toBe('land');
    expect(symbolSetOf('air-defense')).toBe('land');
    expect(symbolSetOf('air-drone')).toBe('air');
    expect(symbolSetOf('dismounted-infantry')).toBe('dismounted');
  });
});

describe('codes the app would not write are not decoded (kept as they are)', () => {
  it('rejects land 2525D codes with a context, HQ/TF/FD or modifiers', () => {
    const plain = composeSidc('friend', 'sniper');
    expect(decomposeSidc(plain)).not.toBeNull();
    expect(decomposeSidc(plain.slice(0, 2) + '1' + plain.slice(3))).toBeNull(); // exercise context
    expect(decomposeSidc(plain.slice(0, 7) + '2' + plain.slice(8))).toBeNull(); // headquarters
    expect(decomposeSidc(plain.slice(0, 16) + '0100')).toBeNull(); // a modifier
    expect(decomposeSidc(plain.slice(0, 8) + '19' + plain.slice(10))).toBeNull(); // an echelon it does not offer
  });

  it('rejects land 2525C codes with modifiers or an echelon field it does not write', () => {
    expect(decomposeSidc('SFGPUCI--------')).not.toBeNull();
    expect(decomposeSidc('SFGPUCI---AD---')).toBeNull(); // a headquarters platoon
    expect(decomposeSidc('SFGPUCI-----USX')).toBeNull(); // country and order of battle
  });
});

describe('more land unit types (2525D land unit entities)', () => {
  it.each([
    ['special-forces', 'Special forces', '121700'],
    ['sof', 'Special operations forces', '121800'],
    ['air-assault', 'Air assault', '120100'],
    ['aviation', 'Aviation', '120600'],
    ['drone-unit', 'Drone unit', '121900'],
    ['military-police', 'Military police', '141200'],
    ['signal', 'Signal', '111000'],
    ['civil-affairs', 'Civil affairs', '110200'],
    ['cbrn', 'CBRN', '140100'],
    ['supply', 'Supply', '160200'],
    ['maintenance', 'Maintenance', '161100'],
    ['transportation', 'Transportation', '163600'],
  ] as const)('%s is the land unit "%s" (entity %s)', (id, label, entity) => {
    expect(UNIT_TYPES.find((t) => t.id === id)).toMatchObject({ label, set: 'land' });
    expect(composeSidc('friend', id, 'platoon')).toBe(`1003100014${entity}0000`);
  });
});

describe('more dismounted individual roles', () => {
  it.each([
    ['dismounted-eod', 'Explosive ordnance disposal', '110201'],
    ['dismounted-forward-observer', 'Forward observer', '110202'],
    ['dismounted-joint-fire-support', 'Joint fire support', '110203'],
    ['dismounted-liaison', 'Liaison', '110204'],
    ['dismounted-messenger', 'Messenger', '110205'],
    ['dismounted-security', 'Security', '110208'],
    ['dismounted-designated-marksman', 'Designated marksman', '110211'],
    ['dismounted-close-protection', 'Close protection', '110216'],
    ['dismounted-demolition', 'Demolition', '110219'],
    ['dismounted-commander', 'Commander', '110220'],
    ['dismounted-second-in-command', 'Second in command', '110221'],
    ['dismounted-rifleman', 'Rifleman', '110301'],
    ['dismounted-grenadier', 'Grenadier', '110309'],
    ['dismounted-mortar', 'Mortar', '110314'],
    ['dismounted-rocket-launcher', 'Rocket launcher', '110315'],
    ['dismounted-antitank', 'Antitank', '110316'],
  ] as const)('%s is the dismounted individual "%s" (entity %s)', (id, label, entity) => {
    expect(UNIT_TYPES.find((t) => t.id === id)).toMatchObject({ label, set: 'dismounted' });
    expect(composeSidc('friend', id)).toBe(`1003270000${entity}0000`);
  });

  it('lists every dismounted type as a role, Unspecified first', () => {
    expect(DISMOUNTED_ROLES[0]).toBe('dismounted-unspecified');
    expect(DISMOUNTED_ROLES).toEqual(UNIT_TYPES.filter((t) => t.set === 'dismounted').map((t) => t.id));
    expect(DISMOUNTED_ROLES).toHaveLength(27);
  });

  it('turns a role into its entity and back; Unspecified is empty and anything unknown is Unspecified', () => {
    for (const r of DISMOUNTED_ROLES) expect(roleOfEntity(entityOfRole(r))).toBe(r);
    expect(entityOfRole('dismounted-unspecified')).toBe('');
    expect(entityOfRole('dismounted-medical')).toBe('110102');
    for (const e of ['', null, undefined, '119999', '000000', 'nope']) expect(roleOfEntity(e)).toBe('dismounted-unspecified');
  });
});

describe('teammateSidc', () => {
  it('is a friendly dismounted individual, with the leader mark (71) when leader is on', () => {
    expect(teammateSidc('110102', false)).toBe('10032700001101020000');
    expect(teammateSidc('110102', true)).toBe('10032700711101020000');
    expect(teammateSidc('', true)).toBe('10032700710000000000');
  });

  it('draws Unspecified for no role or a role this app does not know', () => {
    expect(teammateSidc('119999', false)).toBe('10032700000000000000');
    expect(teammateSidc(null, null)).toBe('10032700000000000000');
    expect(teammateSidc(undefined, true)).toBe('10032700710000000000');
  });

  it('is valid to milsymbol for every role, leader or not', () => {
    for (const r of DISMOUNTED_ROLES)
      for (const leader of [false, true]) expect([r, leader, new ms.Symbol(teammateSidc(entityOfRole(r), leader)).isValid()]).toEqual([r, leader, true]);
  });
});
