# Settings screen — design

Status: draft for approval (2026-11-27). `map/` only.

## Why

The settings live in the map's side panel, which is too narrow for them. Team, About and Account are full screens with
the app's standard page frame; Settings becomes one too.

## Goals

- A full **Settings** screen at `/settings`, in the standard page frame (`PageChrome`: topo `Backdrop`, pinned
  `PageTopBar` titled `SETTINGS` with Back, `PageTopDivider` once scrolled), like About.
- The same seven groups and controls as the side panel today (Location, Profile, Map, MGRS grid, Units, North &
  declination, Display). Each setting behaves exactly as it does now.
- **Portrait:** the pinned bar, then every group in one scroll (Location first, as now), content capped at About's
  width.
- **Landscape:** a left column (`PAGE_LEFT_SHARE`, with the backdrop and the pinned bar) holding **Location** and
  **Profile** (callsign). It does not scroll. The right side scrolls the other five groups in their current order.
- The map menu's **Settings** row closes the side menu and opens the screen (as Team and About do). Back returns to the
  map.

## Non-goals

- A live preview of look-and-feel settings (grid color, symbol size, basemap…) while on the screen. Accepted for now.
- Reaching Settings from anywhere other than the map menu (not the missions ☰ sheet).
- Folding the left column.
- Changing any setting, its wording or its controls.

## Anti-goals

- A setting that becomes unreachable in either orientation.
- A header that differs from the other non-map screens.

## Behaviour that moves with it

- **Manual position → Change:** closes the Settings screen (back to the map) and opens the "Set manually" box there,
  as the side panel does today (`useManualEntry.open('settings', …)`).
- **G-M angle and declination readouts** keep reading the map's last camera center.
- The **location-off notice** shows at the top of Location, as now.

## Approaches

One sensible way: a route screen built from `PageChrome`, reusing the existing groups. The groups move out of
`SettingsMenu.tsx` into the new screen's feature folder as components. Location and Profile are separate components so
landscape can place them on the left. A side-panel screen kept alongside was rejected: it doubles the code, and the
panel's lack of room is the reason for the change.

## Left to the builder

- File names and split.
- The scroll-offset divider in landscape (the right side's scroll drives it, as on About).
- Moving the side-menu tests to the screen.
- Removing the `settings` menu (registry, params, icons) once nothing opens it.
