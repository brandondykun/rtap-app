export type Affiliation = 'friend' | 'hostile' | 'neutral' | 'unknown';
export const AFFILIATIONS: readonly Affiliation[] = ['friend', 'hostile', 'neutral', 'unknown'];
export const AFFILIATION_LABELS: Record<Affiliation, string> = { friend: 'Friendly', hostile: 'Hostile', neutral: 'Neutral', unknown: 'Unknown' };

export type UnitType =
  | 'unspecified'
  | 'infantry'
  | 'mechanized-infantry'
  | 'motorized-infantry'
  | 'light-infantry'
  | 'armor'
  | 'anti-armor'
  | 'recon'
  | 'medical'
  | 'engineer'
  | 'artillery'
  | 'mortar'
  | 'field-artillery-observer'
  | 'joint-fire-support'
  | 'sniper'
  | 'air-defense'
  | 'special-forces'
  | 'sof'
  | 'air-assault'
  | 'aviation'
  | 'drone-unit'
  | 'military-police'
  | 'signal'
  | 'civil-affairs'
  | 'cbrn'
  | 'supply'
  | 'maintenance'
  | 'transportation'
  | 'air-unspecified'
  | 'air-fixed-wing'
  | 'air-rotary-wing'
  | 'air-drone'
  | 'air-civilian-drone'
  | 'dismounted-unspecified'
  | 'dismounted-infantry'
  | 'dismounted-medical'
  | 'dismounted-recon'
  | 'dismounted-signal'
  | 'dismounted-military-police'
  | 'dismounted-observer'
  | 'dismounted-sniper'
  | 'dismounted-sof'
  | 'dismounted-machine-gun'
  | 'dismounted-police'
  | 'dismounted-eod'
  | 'dismounted-forward-observer'
  | 'dismounted-joint-fire-support'
  | 'dismounted-liaison'
  | 'dismounted-messenger'
  | 'dismounted-security'
  | 'dismounted-designated-marksman'
  | 'dismounted-close-protection'
  | 'dismounted-demolition'
  | 'dismounted-commander'
  | 'dismounted-second-in-command'
  | 'dismounted-rifleman'
  | 'dismounted-grenadier'
  | 'dismounted-mortar'
  | 'dismounted-rocket-launcher'
  | 'dismounted-antitank';

/** Which symbols a unit is drawn from: land units, aircraft, or one person on foot (2525D symbol sets 10, 01, 27). */
export type SymbolSet = 'land' | 'air' | 'dismounted';
export const SYMBOL_SETS: readonly SymbolSet[] = ['land', 'air', 'dismounted'];
export const SYMBOL_SET_LABELS: Record<SymbolSet, string> = { land: 'Land', air: 'Air', dismounted: 'Dismounted' };
/** 2525D symbol set code (SIDC positions 5-6). */
const SET_CODE: Record<SymbolSet, string> = { land: '10', air: '01', dismounted: '27' };
/** Each set's Unspecified type: where its Unit type starts. */
export const UNSPECIFIED_UNIT: Record<SymbolSet, UnitType> = { land: 'unspecified', air: 'air-unspecified', dismounted: 'dismounted-unspecified' };

type UnitFunction = { label: string; set: SymbolSet; keywords?: string } & ({ functionId: string } | { entity: string });

/**
 * Unit types with their 2525C ground-unit function IDs (6 chars), or for those 2525C does not have, their 2525D entity
 * (6 digits) in their set, which gives them a 2525D SIDC. Air and dismounted individual types exist only as 2525D
 * (names from the 2525D air and APP-6D set 27 tables). A type's set is stated, never read from its id (`air-defense` is
 * a land unit).
 */
const UNIT_FUNCTIONS: Record<UnitType, UnitFunction> = {
  unspecified: { label: 'Unspecified', set: 'land', functionId: 'U-----' },
  infantry: { label: 'Infantry', set: 'land', functionId: 'UCI---' },
  'mechanized-infantry': { label: 'Mechanized infantry', set: 'land', functionId: 'UCIZ--' },
  'motorized-infantry': { label: 'Motorized infantry', set: 'land', functionId: 'UCIM--' },
  'light-infantry': { label: 'Light infantry', set: 'land', functionId: 'UCIL--' },
  armor: { label: 'Armor', set: 'land', functionId: 'UCA---' },
  'anti-armor': { label: 'Anti-armor', set: 'land', functionId: 'UCAA--' },
  recon: { label: 'Reconnaissance', set: 'land', functionId: 'UCR---' },
  medical: { label: 'Medical', set: 'land', functionId: 'USM---' },
  engineer: { label: 'Engineer', set: 'land', functionId: 'UCE---' },
  artillery: { label: 'Artillery', set: 'land', functionId: 'UCF---' },
  mortar: { label: 'Mortar', set: 'land', functionId: 'UCFM--' },
  'field-artillery-observer': { label: 'Field artillery observer', set: 'land', entity: '130400' },
  'joint-fire-support': { label: 'Joint fire support', set: 'land', entity: '130500' },
  sniper: { label: 'Sniper', set: 'land', entity: '121500' },
  'air-defense': { label: 'Air defense', set: 'land', functionId: 'UCD---' },
  // 2525D land unit entities. Aviation and Drone unit are ground units that fly them; the aircraft are in Air.
  'special-forces': { label: 'Special forces', set: 'land', entity: '121700', keywords: 'SF' },
  sof: { label: 'Special operations forces', set: 'land', entity: '121800', keywords: 'SOF' },
  'air-assault': { label: 'Air assault', set: 'land', entity: '120100' },
  aviation: { label: 'Aviation', set: 'land', entity: '120600', keywords: 'helicopter rotary wing' },
  'drone-unit': { label: 'Drone unit', set: 'land', entity: '121900', keywords: 'UAS UAV' },
  'military-police': { label: 'Military police', set: 'land', entity: '141200', keywords: 'MP' },
  signal: { label: 'Signal', set: 'land', entity: '111000' },
  'civil-affairs': { label: 'Civil affairs', set: 'land', entity: '110200', keywords: 'CA' },
  cbrn: { label: 'CBRN', set: 'land', entity: '140100', keywords: 'chemical biological radiological nuclear' },
  supply: { label: 'Supply', set: 'land', entity: '160200', keywords: 'logistics' },
  maintenance: { label: 'Maintenance', set: 'land', entity: '161100' },
  transportation: { label: 'Transportation', set: 'land', entity: '163600', keywords: 'logistics' },
  'air-unspecified': { label: 'Unspecified', set: 'air', entity: '000000' },
  'air-fixed-wing': { label: 'Fixed wing', set: 'air', entity: '110100' },
  'air-rotary-wing': { label: 'Rotary wing', set: 'air', entity: '110200', keywords: 'helicopter' },
  'air-drone': { label: 'Drone', set: 'air', entity: '110300', keywords: 'UAS UAV' },
  'air-civilian-drone': { label: 'Civilian drone', set: 'air', entity: '120300', keywords: 'UAS UAV' },
  'dismounted-unspecified': { label: 'Unspecified', set: 'dismounted', entity: '000000' },
  'dismounted-infantry': { label: 'Infantry', set: 'dismounted', entity: '110101', keywords: 'rifleman' },
  'dismounted-medical': { label: 'Medic', set: 'dismounted', entity: '110102' },
  'dismounted-recon': { label: 'Reconnaissance', set: 'dismounted', entity: '110103' },
  'dismounted-signal': { label: 'Signal', set: 'dismounted', entity: '110104' },
  'dismounted-military-police': { label: 'Military police', set: 'dismounted', entity: '110206', keywords: 'MP' },
  'dismounted-observer': { label: 'Observer', set: 'dismounted', entity: '110207' },
  'dismounted-sniper': { label: 'Sniper', set: 'dismounted', entity: '110209' },
  'dismounted-sof': { label: 'Special operations forces', set: 'dismounted', entity: '110210', keywords: 'SOF' },
  'dismounted-machine-gun': { label: 'Machine gun', set: 'dismounted', entity: '110305', keywords: 'MG' },
  'dismounted-police': { label: 'Police', set: 'dismounted', entity: '120101' },
  'dismounted-eod': { label: 'Explosive ordnance disposal', set: 'dismounted', entity: '110201', keywords: 'EOD' },
  'dismounted-forward-observer': { label: 'Forward observer', set: 'dismounted', entity: '110202', keywords: 'FO' },
  'dismounted-joint-fire-support': { label: 'Joint fire support', set: 'dismounted', entity: '110203', keywords: 'JTAC' },
  'dismounted-liaison': { label: 'Liaison', set: 'dismounted', entity: '110204' },
  'dismounted-messenger': { label: 'Messenger', set: 'dismounted', entity: '110205', keywords: 'runner' },
  'dismounted-security': { label: 'Security', set: 'dismounted', entity: '110208' },
  'dismounted-designated-marksman': { label: 'Designated marksman', set: 'dismounted', entity: '110211', keywords: 'DMR' },
  'dismounted-close-protection': { label: 'Close protection', set: 'dismounted', entity: '110216', keywords: 'PSD' },
  'dismounted-demolition': { label: 'Demolition', set: 'dismounted', entity: '110219' },
  'dismounted-commander': { label: 'Commander', set: 'dismounted', entity: '110220', keywords: 'CDR' },
  'dismounted-second-in-command': { label: 'Second in command', set: 'dismounted', entity: '110221', keywords: '2IC' },
  'dismounted-rifleman': { label: 'Rifleman', set: 'dismounted', entity: '110301' },
  'dismounted-grenadier': { label: 'Grenadier', set: 'dismounted', entity: '110309', keywords: 'grenade launcher' },
  'dismounted-mortar': { label: 'Mortar', set: 'dismounted', entity: '110314' },
  'dismounted-rocket-launcher': { label: 'Rocket launcher', set: 'dismounted', entity: '110315' },
  'dismounted-antitank': { label: 'Antitank', set: 'dismounted', entity: '110316', keywords: 'AT' },
};

export const UNIT_TYPES: readonly { id: UnitType; label: string; set: SymbolSet; keywords?: string }[] = (
  Object.keys(UNIT_FUNCTIONS) as UnitType[]
).map((id) => {
  const { label, set, keywords } = UNIT_FUNCTIONS[id];
  return keywords ? { id, label, set, keywords } : { id, label, set };
});

/** The set a unit SIDC is drawn from, read from the code itself (also one the app cannot edit), or null. */
export function symbolSetOfSidc(sidc: string): SymbolSet | null {
  if (/^\d{20}$/.test(sidc)) return SYMBOL_SETS.find((s) => SET_CODE[s] === sidc.slice(4, 6)) ?? null;
  return sidc.length === 15 && sidc[0] === 'S' && sidc[2] === 'G' ? 'land' : null;
}

/** The set a unit type is drawn from. */
export function symbolSetOf(unitType: UnitType): SymbolSet {
  return UNIT_FUNCTIONS[unitType].set;
}

const AFFILIATION_CODE: Record<Affiliation, string> = { friend: 'F', hostile: 'H', neutral: 'N', unknown: 'U' };
/** 2525D standard identity, SIDC position 4. */
const IDENTITY_CODE: Record<Affiliation, string> = { friend: '3', hostile: '6', neutral: '4', unknown: '1' };

export type Echelon =
  | 'unspecified'
  | 'team'
  | 'squad'
  | 'section'
  | 'platoon'
  | 'company'
  | 'battalion'
  | 'regiment'
  | 'brigade'
  | 'division'
  | 'corps'
  | 'army'
  | 'army-group'
  | 'region'
  | 'command';

/**
 * Echelon amplifiers, Team up to Command: 2525C SIDC positions 11-12 ("--" when unspecified) and the 2525D one
 * (positions 9-10, "00" when unspecified).
 */
export const ECHELONS: readonly { id: Echelon; label: string; code: string; dCode: string }[] = [
  { id: 'unspecified', label: 'Unspecified', code: '--', dCode: '00' },
  { id: 'team', label: 'Team', code: '-A', dCode: '11' },
  { id: 'squad', label: 'Squad', code: '-B', dCode: '12' },
  { id: 'section', label: 'Section', code: '-C', dCode: '13' },
  { id: 'platoon', label: 'Platoon', code: '-D', dCode: '14' },
  { id: 'company', label: 'Company', code: '-E', dCode: '15' },
  { id: 'battalion', label: 'Battalion', code: '-F', dCode: '16' },
  { id: 'regiment', label: 'Regiment', code: '-G', dCode: '17' },
  { id: 'brigade', label: 'Brigade', code: '-H', dCode: '18' },
  { id: 'division', label: 'Division', code: '-I', dCode: '21' },
  { id: 'corps', label: 'Corps/MEF', code: '-J', dCode: '22' },
  { id: 'army', label: 'Army', code: '-K', dCode: '23' },
  { id: 'army-group', label: 'Army Group/Front', code: '-L', dCode: '24' },
  { id: 'region', label: 'Region/Theater', code: '-M', dCode: '25' },
  { id: 'command', label: 'Command', code: '-N', dCode: '26' },
];

const ECHELON_BY_CODE = new Map(ECHELONS.map((e) => [e.code, e.id]));
const ECHELON_BY_D_CODE = new Map(ECHELONS.map((e) => [e.dCode, e.id]));
const AFFILIATION_BY_CODE = new Map(AFFILIATIONS.map((a) => [AFFILIATION_CODE[a], a]));
const AFFILIATION_BY_IDENTITY = new Map(AFFILIATIONS.map((a) => [IDENTITY_CODE[a], a]));
const UNIT_TYPE_BY_FUNCTION = new Map<string, UnitType>();
const UNIT_TYPE_BY_ENTITY = new Map<string, UnitType>();
for (const t of Object.keys(UNIT_FUNCTIONS) as UnitType[]) {
  const f = UNIT_FUNCTIONS[t];
  // By set and entity: the same entity digits mean different things in different sets.
  if ('entity' in f) UNIT_TYPE_BY_ENTITY.set(SET_CODE[f.set] + f.entity, t);
  else UNIT_TYPE_BY_FUNCTION.set(f.functionId, t);
}

/** A 2525D SIDC (20 digits) the app reads: version 10, reality context, a land unit (symbol set 10), present. */
function isLandUnitD(sidc: string): boolean {
  // As the app writes it: reality context, no HQ/TF/FD, no modifiers (anything more is kept, not rewritten).
  return /^\d{20}$/.test(sidc) && sidc.startsWith('100') && sidc.slice(4, 6) === '10' && sidc.slice(6, 8) === '00' && sidc.slice(16) === '0000';
}

/**
 * An air or dismounted individual SIDC as the app writes it: version 10, context 0, a set it offers, present, no
 * HQ/TF/FD, no echelon (`00`: these sets have none) and no modifiers. Its set code, or null.
 */
function airOrDismountedSet(sidc: string): string | null {
  if (!/^\d{20}$/.test(sidc) || !sidc.startsWith('10') || sidc[2] !== '0') return null;
  const set = sidc.slice(4, 6);
  if (set !== SET_CODE.air && set !== SET_CODE.dismounted) return null;
  return sidc.slice(6, 10) === '0000' && sidc.slice(16) === '0000' ? set : null;
}

/**
 * 2525C SIDC: scheme S, affiliation, dimension G (ground), status P, function ID, echelon (11-12), then `---`. A type
 * 2525C does not have gets a 2525D one: version 10, context 0, identity, land unit 10, present, no HQ/TF/FD, echelon,
 * entity, no modifiers.
 */
export function composeSidc(affiliation: Affiliation, unitType: UnitType, echelon: Echelon = 'unspecified'): string {
  const f = UNIT_FUNCTIONS[unitType];
  const e = ECHELONS.find((x) => x.id === echelon)!;
  // Air and dismounted individual symbols have no echelon: positions 9-10 stay 00.
  if (f.set !== 'land' && 'entity' in f) return `100${IDENTITY_CODE[affiliation]}${SET_CODE[f.set]}0000${f.entity}0000`;
  if ('entity' in f) return `100${IDENTITY_CODE[affiliation]}1000${e.dCode}${f.entity}0000`;
  return `S${AFFILIATION_CODE[affiliation]}GP${f.functionId}${e.code}---`;
}

/** A symbol's affiliation (2525C position 2, 2525D position 4), or null for one the app does not offer (suspect, exercise and so on). */
export function affiliationOf(sidc: string): Affiliation | null {
  if (/^\d{20}$/.test(sidc)) return AFFILIATION_BY_IDENTITY.get(sidc[3]) ?? null;
  return AFFILIATION_BY_CODE.get(sidc[1]) ?? null;
}

/**
 * A unit SIDC the app can edit (land, air or dismounted), exactly as the app writes them. Anything more (an echelon it
 * does not offer, headquarters, modifiers) is null, so the unit keeps its code instead of losing those on a save.
 */
export function decomposeSidc(sidc: string): { affiliation: Affiliation; unitType: UnitType; echelon: Echelon } | null {
  if (isLandUnitD(sidc)) {
    const affiliation = AFFILIATION_BY_IDENTITY.get(sidc[3]);
    const unitType = UNIT_TYPE_BY_ENTITY.get(SET_CODE.land + sidc.slice(10, 16));
    const echelon = ECHELON_BY_D_CODE.get(sidc.slice(8, 10));
    if (!affiliation || !unitType || !echelon) return null;
    return { affiliation, unitType, echelon };
  }
  const set = airOrDismountedSet(sidc);
  if (set) {
    const affiliation = AFFILIATION_BY_IDENTITY.get(sidc[3]);
    const unitType = UNIT_TYPE_BY_ENTITY.get(set + sidc.slice(10, 16));
    return affiliation && unitType ? { affiliation, unitType, echelon: 'unspecified' } : null;
  }
  if (sidc.length !== 15 || sidc[0] !== 'S' || sidc[2] !== 'G' || sidc[3] !== 'P' || sidc.slice(12) !== '---') return null;
  const affiliation = AFFILIATION_BY_CODE.get(sidc[1]);
  const unitType = UNIT_TYPE_BY_FUNCTION.get(sidc.slice(4, 10));
  const echelon = ECHELON_BY_CODE.get(sidc.slice(10, 12));
  if (!affiliation || !unitType || !echelon) return null;
  return { affiliation, unitType, echelon };
}

export const PRESET_SIDCS: readonly string[] = AFFILIATIONS.flatMap((a) =>
  UNIT_TYPES.map((t) => composeSidc(a, t.id)),
);

export const DEFAULT_SIDC = composeSidc('unknown', 'unspecified');

/** Every dismounted individual type, Unspecified first: the roles a member can pick for a mission. */
export const DISMOUNTED_ROLES: readonly UnitType[] = UNIT_TYPES.filter((t) => t.set === 'dismounted').map((t) => t.id);

/** A role's 2525D entity as the server stores it: '' for Unspecified. */
export function entityOfRole(role: UnitType): string {
  const f = UNIT_FUNCTIONS[role];
  return role === 'dismounted-unspecified' || !('entity' in f) ? '' : f.entity;
}

/** The role with this stored entity; Unspecified for none or one this app doesn't know (a newer app's role). */
export function roleOfEntity(entity: string | null | undefined): UnitType {
  if (!entity) return 'dismounted-unspecified';
  return DISMOUNTED_ROLES.find((r) => r !== 'dismounted-unspecified' && entityOfRole(r) === entity) ?? 'dismounted-unspecified';
}

/**
 * A teammate's symbol: a friendly 2525D dismounted individual (version 10, context 0, friend, set 27, present), with
 * the Leader individual amplifier (71) in positions 9-10 when they lead, their role's entity, and no modifiers.
 */
export function teammateSidc(entity: string | null | undefined, leader: boolean | null | undefined): string {
  const role = roleOfEntity(entity);
  const code = role === 'dismounted-unspecified' ? '000000' : entityOfRole(role);
  return `1003${SET_CODE.dismounted}00${leader ? '71' : '00'}${code}0000`;
}
