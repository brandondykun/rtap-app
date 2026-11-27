# Settings Screen Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Move the map's Settings side menu to a full `/settings` screen in the standard page frame.

**Architecture:**
- Task 1 moves the settings groups out of `SettingsMenu.tsx` into components under `src/features/settings/`. The side menu renders them unchanged, so behaviour stays the same and the existing tests still pass.
- Task 2 adds the screen, built from `PageChrome` like `AboutScreen`. It points the map menu's Settings row at the new screen and removes the side menu.

**Tech Stack:** Expo SDK 57 / expo-router, NativeWind, zustand, jest + RNTL.

**Spec:** `docs/superpowers/specs/2026-11-27-settings-screen-design.md` (map repo)

## Global Constraints

- Same seven groups and controls, with the same wording and behaviour:
  - Location;
  - Profile (callsign);
  - Map;
  - MGRS grid;
  - Units;
  - North & declination;
  - Display.
- Standard page frame (`src/components/ui/PageChrome.tsx`):
  - topo `Backdrop` on `bg-surface-sunken`;
  - pinned `PageTopBar` with `title="SETTINGS"` and Back;
  - `PageTopDivider` once the content scrolls;
  - landscape left column `PAGE_LEFT_SHARE` with the backdrop and the pinned bar (the same layout as `AboutScreen` / `TeamFrame`).
- **Portrait:** every group in one scroll, Location first. Content is capped at About's width (`maxWidth: 720`).
- **Landscape:**
  - The left column holds Location (with the location-off notice) and Profile. It is not meant to scroll. It is a `ScrollView` with `bounces={false}` only so very large text never cuts a setting off.
  - The right side scrolls Map, MGRS grid, Units, North & declination and Display, in that order.
  - No fold.
- The map menu's Settings row closes the side menu, then `router.push('/settings')`, as Team and About do. Back returns to the map.
- Settings is reachable only from the map menu.
- Branch: create `feat/settings-screen` in `map/` from the current HEAD before Task 1.
- Checks before a task is done: `npx tsc --noEmit`, `npx eslint src`, `npx jest`.
  - Under full-suite load, these time out but pass alone: EditUnitMenu, AddUnitMenu.failure, departures, MissionsScreen.roles.
- Every `Pressable` className contains `active:opacity-60` written literally.
- Don't run prettier. No commit trailers. Never push.

## Review Focus

1. **Declination typed, then Back with the keyboard up.** Expected: the typed value is saved, as closing the menu does today (the unmount commit). Pinned in Task 2.
2. **Manual position → Change.** Expected: the Settings screen closes (`router.back()`) and the "Set manually" box opens on the map (`useManualEntry` phase `entry`, origin `settings`). Pinned in Task 2.
3. **Landscape with the location-off notice, manual position and callsign all showing.** Expected: everything on the left is still reachable, which is why the left is a non-bouncing `ScrollView`. Pinned in Task 2 (the left column is a ScrollView holding Location and Profile).
4. **Opening Settings from the map menu.** Expected: the side menu closes first, so Back lands on a clear map. Pinned in Task 2.
5. **About's "Settings guide".** Expected: unaffected. The existing About tests must still pass.

---

### Task 1: Move the groups out of the side menu (no behaviour change)

**Files:**
- Create: `map/src/features/settings/SettingsGroups.tsx`
- Modify: `map/src/features/menus/menus/SettingsMenu.tsx` (renders the new components)
- Test: `map/src/features/menus/menus/SettingsMenu.test.tsx` (unchanged; it must still pass)

**Interfaces:**
- Produces, all from `SettingsGroups.tsx`:
  - `export function YouSettings(): JSX.Element` renders `LocationOffNotice`, `LocationSettingsGroup` and the Profile group, in that order.
  - `export function MapSettings(): JSX.Element` renders the Map, MGRS grid, Units, North & declination and Display groups, in that order. It owns the declination text state, its error and the pending-text unmount commit (moved as they are).
  - Move the option constants, `parseDeclination`, `GridMagneticLine`, `GmConversionNote` and `ModelDeclinationHint` with them. `settings-format.ts` stays where it is.

- [ ] **Step 1:** Create `SettingsGroups.tsx` by moving code out of `SettingsMenu.tsx`.
  - `SettingsMenu` then renders `<MenuHeader …/>`, `<YouSettings />` and `<MapSettings />` inside its existing `View`.
  - No wording, order or behaviour changes.
- [ ] **Step 2:** Run `npx jest src/features/menus src/features/location src/features/profile`. Expected: all pass, with no test edits.
- [ ] **Step 3:** Run the checks.
- [ ] **Step 4:** Commit: `refactor: settings groups as components, ready for their own screen`

### Task 2: The Settings screen, and the side menu goes

**Files:**
- Create:
  - `map/src/features/settings/SettingsScreen.tsx`
  - `map/src/app/settings.tsx` (route; default export renders `<SettingsScreen />`)
  - `map/src/features/settings/SettingsScreen.test.tsx` (the old menu tests move here)
- Modify:
  - `map/src/features/menus/menus/AppRootMenu.tsx` and its test (the Settings row)
  - `map/src/features/location/LocationSettings.tsx` (`edit`: no longer calls `useMenu.closeMenu`)
  - `map/src/features/menus/registry.ts`, `map/src/features/menus/params.ts` (remove `settings`)
  - Any test that lists menu ids or icons (`menu-icons.test.ts`, `MenuHost.test.tsx`, `stores/menu.test.ts`) only where it names `settings`
- Delete:
  - `map/src/features/menus/menus/SettingsMenu.tsx`
  - `map/src/features/menus/menus/SettingsMenu.test.tsx`, after its cases move

**Interfaces:**
- Consumes: `YouSettings`, `MapSettings` (Task 1).
- Produces:
  - The route `/settings`.
  - `LocationSettingsGroup({ onLeave }: { onLeave?: () => void })`. `edit` calls `onLeave?.()`, then `useManualEntry.open('settings', manual)`.
  - `YouSettings({ onLeave }: { onLeave?: () => void })` passes `onLeave` through.

- [ ] **Step 1: Write the failing tests** in `SettingsScreen.test.tsx`:
  - **Move every case** from `SettingsMenu.test.tsx`, rendering `<SettingsScreen />` instead of the menu. Keep their assertions. The menu's ✕/Close case becomes the Back case below.
  - **Portrait:**
    - `screen.getByRole('header', { name: 'SETTINGS' })` exists.
    - A `Back` press calls `router.back()`.
    - The group testIDs `menu-group-Location` … `menu-group-Display` appear in one scroll (`settings-scroll`), in the order Location, Profile, Map, MGRS grid, Units, North & declination, Display.
  - **Landscape** (mock `useWindowDimensions` at 844×390, as `TeamScreen.test.tsx` does):
    - `settings-side` (the left ScrollView, `bounces={false}`) contains `menu-group-Location` and `menu-group-Profile`.
    - `settings-scroll` contains the other five, in order, and neither Location nor Profile.
  - **Declination kept on Back:** turn on Manual declination, type `12.5`, unmount without submitting. `useSettings.getState().declinationOverrideDeg` is `12.5`.
  - **Manual position → Change:**
    - Set source `manual` with a saved position.
    - Press Change.
    - `router.back()` was called, and `useManualEntry.getState()` has `phase: 'entry', origin: 'settings'`.
  - **In `AppRootMenu.test.tsx`:** pressing `Settings` empties the menu stack (`useMenu.getState().stack` is `[]`) and calls `router.push('/settings')`. Replace the case that expected the stack `['settings']`.
- [ ] **Step 2:** Run them to verify they fail. Run `npx jest src/features/settings src/features/menus/menus/AppRootMenu`.
- [ ] **Step 3: Implement.**
  - **`SettingsScreen`**, built from `AboutScreen`'s structure:
    - Portrait: `settings-portrait`; Backdrop; `PageTopBar testID="settings-top" title="SETTINGS" onBack={router.back}`; `PageTopDivider` driven by `useScrolled`; ScrollView `settings-scroll` with `<YouSettings onLeave={router.back} /><MapSettings />` (maxWidth 720).
    - Landscape: `settings-landscape`; the left column with Backdrop, the pinned bar and ScrollView `settings-side` (`bounces={false}`) holding `<YouSettings onLeave={router.back} />`; the right ScrollView `settings-scroll` holding `<MapSettings />`.
  - **Route:** `src/app/settings.tsx`. Use the root Stack's default screen options, as `about` does; check `_layout.tsx` and match About's entry if it has one.
  - **`AppRootMenu`:** the Settings row calls `close(); router.push('/settings')`.
  - **`LocationSettings`:** `edit` uses `onLeave`.
  - **Remove the `settings` menu** from the registry and params. Delete `SettingsMenu.tsx` and its test.
- [ ] **Step 4:** Run the tests to verify they pass, then run the checks.
- [ ] **Step 5:** Commit: `feat: Settings is its own screen; the map menu opens it`
