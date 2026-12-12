import { useEffect, useMemo } from 'react';
import { Text, View } from 'react-native';

import { MenuSection } from '@/components/menu/MenuSection';
import { MenuSegmented } from '@/components/menu/MenuSegmented';
import { MenuSelect } from '@/components/menu/MenuSelect';
import { TextField } from '@/components/ui/TextField';
import {
  AFFILIATION_LABELS,
  AFFILIATIONS,
  composeSidc,
  ECHELONS,
  SYMBOL_SET_LABELS,
  SYMBOL_SETS,
  symbolSetOf,
  UNIT_TYPES,
  UNSPECIFIED_UNIT,
  type Affiliation,
  type Echelon,
  type SymbolSet,
  type UnitType,
} from '@/features/symbology/presets';
import { warmSymbolThumbnails } from '@/features/symbology/render/use-symbol-thumbnail';
import { SymbolImage } from '@/features/symbology/SymbolImage';
import { useDraft, type DraftMode } from '@/stores/draft';

import { NAME_PREFIX } from '../naming';
import { LocationSection } from './form/LocationSection';
import { NotesSection } from './form/NotesSection';
import { UnitRangesSection } from './form/UnitRangesSection';
import { useAutoName } from './form/use-auto-name';

// Each set's types: its Unspecified first, as in Echelon, then alphabetically.
const UNIT_OPTIONS: Record<SymbolSet, { value: UnitType; label: string; keywords?: string }[]> = Object.fromEntries(
  SYMBOL_SETS.map((set) => [
    set,
    UNIT_TYPES.filter((t) => t.set === set)
      .map((t) => ({ value: t.id, label: t.label, ...(t.keywords ? { keywords: t.keywords } : {}) }))
      .sort((a, b) => Number(b.value === UNSPECIFIED_UNIT[set]) - Number(a.value === UNSPECIFIED_UNIT[set]) || a.label.localeCompare(b.label)),
  ]),
) as Record<SymbolSet, { value: UnitType; label: string; keywords?: string }[]>;
/** After the menu has opened, so its opening never waits on drawing the type symbols. */
const WARM_SYMBOLS_MS = 400;
// Kept in size order (team up to division), not alphabetical.
const ECHELON_OPTIONS = ECHELONS.map((e) => ({ value: e.id, label: e.label }));

/** The Add/Edit unit form. It edits only the draft store; the menu decides when to write. */
export function UnitForm({ missionId, mode }: { missionId: string; mode: DraftMode }) {
  const affiliation = useDraft((s) => s.affiliation);
  const unitType = useDraft((s) => s.unitType);
  const echelon = useDraft((s) => s.echelon);
  const name = useDraft((s) => s.name);
  const locked = useDraft((s) => s.locked);
  const kept = useDraft((s) => s.keptSidc !== null);
  const setAffiliation = useDraft((s) => s.setAffiliation);
  const setUnitType = useDraft((s) => s.setUnitType);
  const setSymbolSet = useDraft((s) => s.setSymbolSet);
  const symbolSet = symbolSetOf(unitType);
  const setEchelon = useDraft((s) => s.setEchelon);
  const setName = useDraft((s) => s.setName);
  useAutoName(missionId, mode, NAME_PREFIX[affiliation]);
  // Each type with its symbol in the chosen affiliation: in the list the size Point type uses, a little smaller in the field.
  const unitOptions = useMemo(
    () =>
      UNIT_OPTIONS[symbolSet].map((o) => {
        const sidc = composeSidc(affiliation, o.value);
        return { ...o, icon: <SymbolImage sidc={sidc} width={32} height={26} />, fieldIcon: <SymbolImage sidc={sidc} width={26} height={20} /> };
      }),
    [affiliation, symbolSet],
  );
  // Draw them before Unit type is opened, so its list shows them at once (cached after, across launches too).
  useEffect(() => {
    if (locked) return;
    return warmSymbolThumbnails(
      UNIT_OPTIONS[symbolSet].map((o) => composeSidc(affiliation, o.value)),
      WARM_SYMBOLS_MS,
    );
  }, [affiliation, symbolSet, locked]);

  return (
    <View>
      <MenuSection label="Name">
        <TextField mono clearable editable={!locked} accessibilityLabel="Name" value={name} onChangeText={setName} autoCapitalize="characters" autoCorrect={false} maxLength={40} />
      </MenuSection>
      <LocationSection />
      {kept ? (
        <Text className="px-4 pb-4 text-sm text-text-muted">
          This symbol is from a newer version of RTAP. Changing its affiliation, symbol set, type or echelon replaces it.
        </Text>
      ) : null}
      {/* Its own row: beside Name the four symbols were squeezed. */}
      <MenuSection label="Affiliation">
        <MenuSegmented<Affiliation>
          options={AFFILIATIONS.map((a) => ({
            value: a,
            label: AFFILIATION_LABELS[a],
            icon: <SymbolImage sidc={composeSidc(a, 'unspecified')} width={30} height={22} />,
          }))}
          value={affiliation}
          onChange={setAffiliation}
          disabled={locked}
        />
      </MenuSection>
      {/* Which symbols the unit is drawn from; each option shows its set's frame in the chosen affiliation. */}
      <MenuSection label="Symbol set">
        <MenuSegmented<SymbolSet>
          options={SYMBOL_SETS.map((set) => ({
            value: set,
            label: SYMBOL_SET_LABELS[set],
            icon: <SymbolImage sidc={composeSidc(affiliation, UNSPECIFIED_UNIT[set])} width={30} height={22} />,
          }))}
          value={symbolSet}
          onChange={setSymbolSet}
          disabled={locked}
        />
      </MenuSection>
      {/* Each on its own row: side by side, long type names were cut off. */}
      <MenuSection label="Unit type">
        <MenuSelect<UnitType> label="Unit type" options={unitOptions} value={unitType} onChange={setUnitType} disabled={locked} />
      </MenuSection>
      {/* Only land units have an echelon: an aircraft or one person has none. */}
      {symbolSet === 'land' ? (
        <MenuSection label="Echelon">
          <MenuSelect<Echelon> label="Echelon" options={ECHELON_OPTIONS} value={echelon} onChange={setEchelon} disabled={locked} />
        </MenuSection>
      ) : null}
      <UnitRangesSection mode={mode} />
      <NotesSection />
    </View>
  );
}
