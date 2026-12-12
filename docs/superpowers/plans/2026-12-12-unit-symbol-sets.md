# Unit Symbol Sets Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Units can be Land, Air or Dismounted individual symbols, chosen in a new Symbol set field, with each set's own unit types; and the app keeps (draws, and never overwrites) unit codes it does not recognise.

**Architecture:** A unit is still one SIDC string, so this is a `map/`-only change: the API stores `sidc` as opaque text (`api/missions/models.py`, max 32), with no migration. Air and dismounted units use 2525D codes (dismounted individuals exist only in 2525D, symbol set 27); land units keep their current codes. The symbol set is not new draft state: it is derived from the unit type, since every unit type belongs to exactly one set.

**Tech Stack:** Expo / React Native, zustand (draft store), milsymbol 3 (drawing), Jest.

**Spec:** the decisions below (agreed in conversation, 2026-12-12).

## Decisions

- Field: **Symbol set**, a three-way `MenuSegmented` under Affiliation: `Land` · `Air` · `Dismounted`. Each option shows the unspecified symbol of that set in the chosen affiliation (as Affiliation's options show their frames).
- Unit type lists only the chosen set's types, Unspecified first, then alphabetically (as today). Changing the set sets the type to that set's Unspecified and the echelon to Unspecified.
- **Echelon shows for Land only.** In the standard, echelon is a land unit amplifier: an aircraft or a single person has none. milsymbol would still draw one if the code held it, so the app always writes `00` in positions 9–10 for air and dismounted codes.
- Points (control measures) are unchanged.
- 2525D code for air and dismounted: version `10`, context `0`, identity (as `IDENTITY_CODE`), set (`01` air, `27` dismounted), status `0`, HQ/TF/FD `0`, amplifier `00`, entity (6 digits), modifiers `0000`. Example: friendly rotary wing `10030100001102000000`.
- First types (names from the 2525D air table and the APP-6D set 27 table; each composed code checked valid in milsymbol):

| Set | id | Label | Entity | keywords |
|---|---|---|---|---|
| Air | `air-unspecified` | Unspecified | `000000` | |
| Air | `air-fixed-wing` | Fixed wing | `110100` | |
| Air | `air-rotary-wing` | Rotary wing | `110200` | helicopter |
| Air | `air-drone` | Drone | `110300` | UAS UAV |
| Air | `air-civilian-drone` | Civilian drone | `120300` | UAS UAV |
| Dismounted | `dismounted-unspecified` | Unspecified | `000000` | |
| Dismounted | `dismounted-infantry` | Infantry | `110101` | rifleman |
| Dismounted | `dismounted-medical` | Medic | `110102` | |
| Dismounted | `dismounted-recon` | Reconnaissance | `110103` | |
| Dismounted | `dismounted-signal` | Signal | `110104` | |
| Dismounted | `dismounted-military-police` | Military police | `110206` | MP |
| Dismounted | `dismounted-observer` | Observer | `110207` | |
| Dismounted | `dismounted-sniper` | Sniper | `110209` | |
| Dismounted | `dismounted-sof` | Special operations forces | `110210` | SOF |
| Dismounted | `dismounted-machine-gun` | Machine gun | `110305` | MG |
| Dismounted | `dismounted-police` | Police | `120101` | |

- **Codes the app does not recognise are kept.** Drawn as-is when milsymbol finds them valid (else the default symbol, as now). Opening one to edit shows a note; saving without touching Affiliation, Symbol set, Unit type or Echelon keeps the code. Copy for the note: **"This symbol is from a newer version of RTAP. Changing its affiliation, symbol set, type or echelon replaces it."**

## Global Constraints

- All user-facing copy says "device", never "phone"; messages say what happened and what to do next.
- Land unit codes and ids stay exactly as they are (saved items and remembered types keep working).
- Match existing patterns: `MenuSection` + `MenuSegmented` + `MenuSelect`, `SymbolImage` for symbols (32 × 26 in lists, 26 × 20 in the field).
- Run `npx tsc --noEmit`, `npx expo lint` and `npx jest` before each commit. No commit trailers.

## Review Focus

1. **Switching back to Land after Air:** Echelon reappears at Unspecified, not a stale value (Task 3 test `resets echelon when the symbol set changes`).
2. **Long-press while the remembered set is Air:** still adds a hostile *land* Unspecified unit (Task 3 test `long press adds a land enemy unit whatever set was last used`).
3. **Editing an unrecognised code, changing only the name or location:** the code survives the save (Task 1 test `keeps an unrecognised symbol when only the name changes`).
4. **Range rings when leaving a ranged type:** Mortar → Air hides the range field and saves no range (Task 3 test `drops a mortar's range when the unit becomes an air unit`).
5. **A 2525D air or dismounted code with an echelon or modifiers the app doesn't write** decodes to null, so it is kept rather than rewritten (Task 2 test `does not decode air or dismounted codes it would not write`).

---

### Task 1: Keep codes the app does not recognise

**Files:**
- Modify: `src/features/symbology/categories.ts` (add `isDrawableSidc`)
- Modify: `src/features/map-items/selectors.ts:40`, `src/features/map-items/repository.ts:190`, `src/features/map-items/layer-rows.ts:105` (draw with `isDrawableSidc`)
- Modify: `src/stores/draft.ts` (`keptSidc`), `src/features/map-items/draft-sidc.ts`, `src/features/map-items/menus/item-adapters.ts` (`select`)
- Modify: `src/features/map-items/commands.ts` (`updateItem` accepts the stored code unchanged)
- Modify: `src/features/map-items/menus/UnitForm.tsx` (the note)
- Test: `src/features/symbology/categories.test.ts`, `src/features/map-items/commands.test.ts` (or the existing commands test file), `src/features/map-items/menus/EditUnitMenu.test.tsx`

**Interfaces:**
- Produces: `isDrawableSidc(sidc: string): boolean` in `categories.ts`: `isKnownSidc(sidc)` or milsymbol `new ms.Symbol(sidc).isValid()`, memoised per code in a `Map`.
- Produces: draft field `keptSidc: string | null` (initial `null`). `draftSidc(d)` returns `d.keptSidc` when set. `setAffiliation`, `setUnitType`, `setEchelon` (and Task 3's `setSymbolSet`) clear it.
- Produces: `startEdit` takes `keptSidc: string | null`.

- [ ] **Step 1: Write the failing tests**
  - `categories.test.ts` › `draws a valid code it cannot edit, but not a broken one`: `isDrawableSidc('10030100001101030000')` is true (an air bomber, a type no task adds), `isKnownSidc` of it is false; `isDrawableSidc('nonsense')` is false.
  - commands test › `updates an item whose stored symbol is unrecognised when the patch keeps it`: insert a point row with sidc `10032700001104030000` directly, `updateItem(ctx, id, { sidc: '10032700001104030000', name: 'X' })` is ok and the row keeps the code; `updateItem` with a different unrecognised code returns `invalid_symbol`.
  - `EditUnitMenu.test.tsx` › `keeps an unrecognised symbol when only the name changes`: an item with sidc `10032700001104030000` (a dismounted taser, a type no task adds); open, Edit, see the note text exactly as in Decisions, change the name, Save; the stored sidc is unchanged.
  - `EditUnitMenu.test.tsx` › `replaces an unrecognised symbol once its type is changed`: as above, pick Unit type → Infantry; the note goes; Save stores `composeSidc('unknown', 'infantry')`.

- [ ] **Step 2: Run them and see them fail**

Run: `npx jest src/features/symbology/categories.test.ts src/features/map-items/menus/EditUnitMenu.test.tsx src/features/map-items/commands`
Expected: FAIL (`isDrawableSidc` not exported; the code is overwritten on save).

- [ ] **Step 3: Implement**
  - `isDrawableSidc` as above; use it in the three drawing spots instead of `isKnownSidc`.
  - `select` in `item-adapters.ts`: `keptSidc = item.sidc && !decomposeSidc(item.sidc) && !pointTypeForSidc(item.sidc) ? item.sidc : null`.
  - `updateItem`: move the `invalid_symbol` check after `findItem`; allow `patch.sidc === item.sidc`.
  - `UnitForm`: when `keptSidc` is set, show the note (muted text, `px-4 pb-4`) above Affiliation.

- [ ] **Step 4: Run the tests and see them pass**

Run: the Step 2 command, then `npx tsc --noEmit && npx expo lint && npx jest`
Expected: all PASS.

- [ ] **Step 5: Commit**

```bash
git add src
git commit -m "feat: keep and draw unit symbols the app does not recognise"
```

### Task 2: Air and dismounted unit types

**Files:**
- Modify: `src/features/symbology/presets.ts`
- Test: `src/features/symbology/presets.test.ts`, `src/features/symbology/categories.test.ts`

**Interfaces:**
- Produces: `type SymbolSet = 'land' | 'air' | 'dismounted'`; `SYMBOL_SETS: readonly SymbolSet[]` (that order); `SYMBOL_SET_LABELS: Record<SymbolSet, string>` (`Land`, `Air`, `Dismounted`).
- Produces: `UnitType` gains the ids in the Decisions table. `UNIT_TYPES` entries become `{ id: UnitType; label: string; set: SymbolSet; keywords?: string }` (land entries `set: 'land'`, existing labels).
- Produces: `symbolSetOf(unitType: UnitType): SymbolSet`; `UNSPECIFIED_UNIT: Record<SymbolSet, UnitType>` (`unspecified`, `air-unspecified`, `dismounted-unspecified`).
- Changes: `composeSidc(affiliation, unitType, echelon?)` writes the 2525D code in Decisions for air and dismounted types, ignoring `echelon`. `decomposeSidc` returns `{ affiliation, unitType, echelon: 'unspecified' }` for those codes. Signatures unchanged.

- [ ] **Step 1: Write the failing tests** (`presets.test.ts`)
  - `composes air and dismounted units as 2525D codes`: `composeSidc('friend', 'air-rotary-wing')` is `'10030100001102000000'`; `composeSidc('hostile', 'dismounted-sniper', 'platoon')` is `'10062700001102090000'` (echelon ignored).
  - `round-trips every unit type in every affiliation`: for each `UNIT_TYPES` × `AFFILIATIONS`, `decomposeSidc(composeSidc(a, t.id))` returns `a` and `t.id`.
  - `every composed unit code is valid to milsymbol`: each code above gives `new ms.Symbol(code).isValid() === true`.
  - `does not decode air or dismounted codes it would not write`: `decomposeSidc('10030100141102000000')` (amplifier `14`) and `decomposeSidc('10030100001102000001')` (a modifier) are null.
  - `knows each type's set`: `symbolSetOf('armor')` is `'land'`, `symbolSetOf('air-defense')` is `'land'`, `symbolSetOf('air-drone')` is `'air'`, `symbolSetOf('dismounted-infantry')` is `'dismounted'`.
  - `categories.test.ts` › `labels air and dismounted units`: `typeLabel(composeSidc('friend', 'dismounted-medical'))` is `'Medic'`.

- [ ] **Step 2: Run them and see them fail**

Run: `npx jest src/features/symbology`
Expected: FAIL (unknown unit types).

- [ ] **Step 3: Implement** in `presets.ts`: give each `UNIT_FUNCTIONS` entry a `set` (land ones `'land'`), add the table's types with `{ label, set, entity, keywords? }`, and key the entity lookup map by `set + entity` so `110101`-style codes don't collide across sets. Never infer a set from an id's prefix (`air-defense` is land).

- [ ] **Step 4: Run the tests and see them pass**

Run: `npx tsc --noEmit && npx expo lint && npx jest`
Expected: all PASS. (`UnitForm` now lists every set's types until Task 3; that is fine between commits.)

- [ ] **Step 5: Commit**

```bash
git add src/features/symbology
git commit -m "feat: air and dismounted individual unit types (2525D)"
```

### Task 3: Symbol set field in the unit form

**Files:**
- Modify: `src/stores/draft.ts` (`setSymbolSet`)
- Modify: `src/features/map-items/menus/UnitForm.tsx`
- Modify: `src/features/map-items/menus/view/item-summary.ts` (no echelon for air and dismounted)
- Test: `src/features/map-items/menus/AddUnitMenu.test.tsx`, `src/stores/draft.test.ts`, `src/features/map-items/menus/view/item-summary.test.ts`
- Modify (root repo): `docs/release-checks.md`

**Interfaces:**
- Consumes: `SymbolSet`, `SYMBOL_SETS`, `SYMBOL_SET_LABELS`, `symbolSetOf`, `UNSPECIFIED_UNIT`, `UNIT_TYPES[].set/keywords` (Task 2); `keptSidc` (Task 1).
- Produces: draft action `setSymbolSet(set: SymbolSet): void`: no-op when `symbolSetOf(unitType) === set`; otherwise `unitType = UNSPECIFIED_UNIT[set]`, `echelon = 'unspecified'`, `keptSidc = null`, and in add mode `remembered.unitType` follows.

- [ ] **Step 1: Write the failing tests**
  - `draft.test.ts` › `resets echelon when the symbol set changes`: from Land Armor at Platoon, `setSymbolSet('air')` gives `unitType 'air-unspecified'`, echelon `'unspecified'`; `setSymbolSet('land')` gives `'unspecified'` and echelon `'unspecified'`.
  - `draft.test.ts` › `long press adds a land enemy unit whatever set was last used`: after `setSymbolSet('air')` in add mode, starting an add with `ENEMY_UNIT` gives `unitType 'unspecified'` (land) and affiliation `'hostile'`.
  - `AddUnitMenu.test.tsx` › `offers Land, Air and Dismounted, each with its own types`: Symbol set shows `Land` selected; press `Air`; Unit type reads `Unit type: Unspecified`; `selectOptionLabels()` is `['Unspecified', 'Civilian drone', 'Drone', 'Fixed wing', 'Rotary wing']`; the `Echelon` section is gone (`queryByTestId('menu-section-Echelon')` null). Press `Land`: Echelon is back.
  - `AddUnitMenu.test.tsx` › `saves a dismounted unit`: Dismounted → Unit type → Sniper → Add; the stored sidc is `composeSidc('hostile', 'dismounted-sniper')`.
  - `AddUnitMenu.test.tsx` › `drops a mortar's range when the unit becomes an air unit`: Mortar, type a range, switch to Air; the range field is gone and the saved item has `threatRangeM` null.
  - `item-summary.test.ts` › `leaves echelon out for air and dismounted units`: `unitSubtitle(composeSidc('friend', 'air-drone')).text` is `'Friendly · Drone'`.

- [ ] **Step 2: Run them and see them fail**

Run: `npx jest src/stores/draft.test.ts src/features/map-items/menus/AddUnitMenu.test.tsx src/features/map-items/menus/view`
Expected: FAIL.

- [ ] **Step 3: Implement**
  - `UnitForm`: a `MenuSection label="Symbol set"` with `MenuSegmented<SymbolSet>` after Affiliation (options: `SYMBOL_SET_LABELS`, icon `<SymbolImage sidc={composeSidc(affiliation, UNSPECIFIED_UNIT[set])} width={30} height={22} />`, `disabled={locked}`); Unit type options filtered to `symbolSetOf(unitType)`, keeping keywords; render the Echelon section only for Land; warm only the current set's symbols.
  - `unitSubtitle`: omit the `· echelon` part when `symbolSetOf(parts.unitType) !== 'land'`.

- [ ] **Step 4: Run the tests and see them pass**

Run: `npx tsc --noEmit && npx expo lint && npx jest`
Expected: all PASS.

- [ ] **Step 5: Check on a device:** Add unit on iPhone and Android: each set's frames in Symbol set; Air and Dismounted symbols on the map; editing one opens with its set and type selected.

- [ ] **Step 6: Commit (map), then add the release check (root)**

```bash
git add src
git commit -m "feat: Symbol set field (Land, Air, Dismounted) in the unit form"
```

In `../docs/release-checks.md`, Map table, after "Add a unit": `| Unit symbol sets | Add unit → Symbol set Land · Air · Dismounted; each lists its own unit types; Echelon shows for Land only. Air and dismounted units draw on the map and reopen with their set and type. | E2E |`, then from the root repo:

```bash
git add docs/release-checks.md
git commit -m "docs: release check for unit symbol sets"
```
