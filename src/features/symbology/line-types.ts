import { mergeStyle } from './style-json';

/** Military control lines the Line menu offers (spec 2026-10-13-lines-design.md §3.1). */
export type LineType =
  | 'phase-line'
  | 'line-of-departure'
  | 'limit-of-advance'
  | 'boundary'
  | 'route'
  | 'axis-of-advance'
  | 'flot'
  | 'restrictive-fire-line'
  | 'coordinated-fire-line'
  | 'fscl'
  | 'feba'
  | 'ld-lc'
  | 'final-coordination-line'
  | 'probable-line-of-deployment'
  | 'battle-handover-line'
  | 'release-line'
  | 'delay-line'
  | 'bridgehead-line'
  | 'main-supply-route'
  | 'alternate-supply-route';

export type LineTypeInfo = {
  id: LineType;
  label: string;
  /** Label prefix ("PL"); null shows the name alone (boundary, axis of advance). */
  prefix: string | null;
  /** Auto names for new lines are `<namePrefix>-n`; the label prefix unless that is null. */
  namePrefix: string;
  /** Older label prefixes: a name already starting with one is shown as it is (routes named RTE-1). */
  oldPrefixes: readonly string[];
  dash: 'solid' | 'dashed';
  width: 'normal' | 'heavy' | 'wide';
  endArrow: boolean;
  decoration: 'none' | 'flot-arcs';
};

const t = (id: LineType, label: string, prefix: string | null, extra: Partial<LineTypeInfo> = {}): LineTypeInfo => ({
  id,
  label,
  prefix,
  namePrefix: prefix ?? '',
  oldPrefixes: [],
  dash: 'solid',
  width: 'normal',
  endArrow: false,
  decoration: 'none',
  ...extra,
});

export const LINE_TYPES: readonly LineTypeInfo[] = [
  t('phase-line', 'Phase line', 'PL'),
  t('line-of-departure', 'Line of departure', 'LD'),
  t('limit-of-advance', 'Limit of advance', 'LOA'),
  t('boundary', 'Boundary', null, { width: 'heavy', namePrefix: 'BDY' }),
  // FM 1-02.2 table 5-17: labelled ROUTE, with no arrowhead on the line.
  t('route', 'Route', 'ROUTE', { oldPrefixes: ['RTE'] }),
  // Table 5-9 shows only the axis's name.
  t('axis-of-advance', 'Axis of advance', null, { width: 'wide', endArrow: true, namePrefix: 'AXIS' }),
  t('flot', 'Forward line of own troops', 'FLOT', { decoration: 'flot-arcs' }),
  t('restrictive-fire-line', 'Restrictive fire line', 'RFL'),
  t('coordinated-fire-line', 'Coordinated fire line', 'CFL', { dash: 'dashed' }),
  t('fscl', 'Fire support coordination line', 'FSCL'),
  // FM 1-02.2 (2024) tables 5-8 and 5-17: a line with its label at both ends.
  t('feba', 'Forward edge of the battle area', 'FEBA'),
  t('ld-lc', 'Line of departure / line of contact', 'LD/LC'),
  t('final-coordination-line', 'Final coordination line', 'FCL'),
  t('probable-line-of-deployment', 'Probable line of deployment', 'PLD', { dash: 'dashed' }),
  t('battle-handover-line', 'Battle handover line', 'BHL'),
  t('release-line', 'Release line', 'RL'),
  t('delay-line', 'Delay line', 'DLY'),
  t('bridgehead-line', 'Bridgehead line', 'BL'),
  t('main-supply-route', 'Main supply route', 'MSR'),
  t('alternate-supply-route', 'Alternate supply route', 'ASR'),
];

const BY_ID = new Map(LINE_TYPES.map((x) => [x.id, x]));

export function lineTypeInfo(id: LineType): LineTypeInfo {
  return BY_ID.get(id)!;
}

/** Auto names for new lines: `<prefix>-n`, with BDY for boundaries and AXIS for axes (which have no label prefix). */
export function lineNamePrefix(type: LineType): string {
  return lineTypeInfo(type).namePrefix;
}

/**
 * "PL RED"; the prefix is not repeated when the name already starts with it ("PL-2"), or with an older prefix of the
 * type ("RTE-1"); boundaries and axes show the name.
 */
export function lineLabel(type: LineType, name: string): string {
  const trimmed = name.trim();
  const { prefix, oldPrefixes } = lineTypeInfo(type);
  if (!prefix) return trimmed;
  const startsWith = (p: string) => trimmed.startsWith(`${p} `) || trimmed.startsWith(`${p}-`) || trimmed === p;
  if (startsWith(prefix) || oldPrefixes.some(startsWith)) return trimmed;
  return `${prefix} ${trimmed}`;
}

/** The style for a line of `type`; pass the line's current style when editing, to keep what this app does not know. */
export function lineStyle(type: LineType, existing?: string | null): string {
  return mergeStyle(existing, ['lineType'], { lineType: type });
}

/** The line type stored in an item's `style`; unknown or missing values read as a phase line. */
export function lineTypeOf(style: string | null): LineType {
  if (!style) return 'phase-line';
  try {
    const value = (JSON.parse(style) as { lineType?: unknown }).lineType;
    return typeof value === 'string' && BY_ID.has(value as LineType) ? (value as LineType) : 'phase-line';
  } catch {
    return 'phase-line';
  }
}
