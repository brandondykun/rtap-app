# Team menu: design

Status: approved in conversation 2026-12-10, doc for review. `map/` only (no API change).

## Intent

On a shared mission's map, a teammate needs to answer "where is everyone, and who can I see?" without leaving the
map: who's on the team, whether each person is visible (map open, background, last seen, not sharing), and a tap to
put the map on someone. Managing the team stays on the existing Team screen.

## Goals

1. A **TEAM** tool in the map toolbar, right after LAYERS, shown only on a shared mission's map.
2. It opens a `team` menu listing **every member** of the mission (a roll call, not only who's visible).
3. Each row's icon is **the teammate's own map marker** and its status text uses **the map's words**, so the menu and
   the map always agree (table below).
4. Tapping a member with a known position **centers the map on them, keeping the zoom**; the menu stays open.
5. A **search** button in the header opens a text field that filters the list by callsign or rank.
6. A **Manage team** icon button in the header, next to search, opens the Team screen (`/team/[missionId]`).

## Layout (owner's mockups, 2026-12-11)

- Header: Close on the left; **TEAM 5** in the middle, the count (everyone, you included, muted, read "Team, 5
  members"; it stays the full count while searching); Search then Manage team (`account-cog-outline`) as outlined icon
  buttons on the right. No Manage team button below the list.
- **Your card** at the top: a darker rounded card (`surface-sunken`, bordered) with your arrow marker, your callsign and
  a small **YOU** pill (the self blue on a dark blue fill) in place of "(you)".
- **Team rows** below, separated by thin lines: the map marker, the callsign, and a status line in words only (no
  second icon beside it: the marker already shows the state, owner's call 2026-12-11):

| State | Status line |
|---|---|
| Map open | **Active** (green, bold) · map open (muted) |
| Background | **Active** · in the background |
| Last seen, last from the map | Last seen 2 hr 6 min ago · had the map open (muted) |
| Last seen, last from the background | Last seen 4 min ago · was in the background (muted) |
| Not sharing | Not sharing their location (muted) |

  Your card uses the same: **Active** · sharing your location, or Not sharing your location. The last-seen detail is in
  the past tense so it can't read as their state now (owner's choice over repeating "map open").
  The screen-reader wording is the full status, unchanged.

## Non-goals

- Distance or bearing to each member (decided against).
- The direction cone in the menu icons (it means something only on the map).
- Any change to who sees whose location, the markers themselves, or the Team screen.

## Anti-goals

- The menu and the map disagreeing about someone's state, even for a moment (a different icon, word or threshold).
- A flash of a wrong state on open (the no-flash rule): rows render only once the member list is read.
- Hiding members who aren't sharing, which would read as them not being on the team.

## Status: same marker, fuller words

| On the map | Menu icon | Menu status |
|---|---|---|
| Solid disc (`teammate` image) | the same image | **Active · map open** |
| Disc with a dark centre (`teammate-hollow`) | the same image | **Active · in the background** |
| Dimmed (opacity 0.5) after `STALE_AFTER_MS` (60 s), age under the callsign | the same image at 0.5, dark centre kept if last from the background | **Last seen 3 min ago · had the map open** / **Last seen 1 hr 20 min ago · was in the background** (the map's label stays the short `formatAge`, "3 min ago") |
| No marker | a grey outline disc (no marker to copy) | **Not sharing their location** |

- The menu reads the same source and rules as `TeammatesLayer`: `useTeammates` positions, `STALE_AFTER_MS`,
  the member names from mission access (`memberName`), the shared age clock, and the same image assets. Shared helpers,
  not copies, so the two can't drift. The menu has room for fuller words than the map's labels (owner's choice,
  2026-12-10); the states and their thresholds are the map's.
- The age ticks while the menu is open, as the map's label does.
- **You** card first, titled with your callsign and a YOU pill (read "ME-SIX (you)"): your own marker as the map draws it, disc and arrow (a
  `self-arrow` image built with the map's images, without the view cone), the sharing status from this
  mission's location switch. Not tappable (ME already centers on you). Search narrows it like any row: it stays only
  while it matches.
- When the mission isn't running, every member shows **Not sharing** and one line says why (e.g. "Locations show
  while the mission is running.").

## Order and search

- Map open and background first, then last seen, then not sharing; alphabetical by callsign within each group (the
  list doesn't jump as people move).
- Search: a search icon in the header; tapping it shows a focused text field (the shared `TextField`) above the
  list, filtering everyone (you included) by callsign, rank or name as you type, case-insensitive. Search closes from its header button (now Close search), as Layers' search does, which also empties it; clearing only empties the field.
  No match: "No members match '…'".

## Approach

One sensible way: a new menu in the existing menu system (`menus` skill: params, `defineMenu`, registry, opened from
the toolbar like LAYERS), so it gets the panel's sheet/drawer, minimize and pinned header for free. A separate screen
would cover the map the user wants to watch move; a hand-built overlay breaks the menus rule.

- Toolbar: a `team` tool next to `layers`, passed only when the mission is shared (`observeMissionShared`), toggling
  the menu as LAYERS does.
- Centering: the draft store's existing "look at a point" move (`lookTarget`), which centers keeping the zoom.
- Manage team: `router.push('/team/[missionId]')`.

## Left to the builder

- Exact icon sizes, the grey outline disc (drawn from theme tokens, not a raw color), and the not-running line's copy
  (goes in the sharing copy list).
- The search icon's placement in the app-family header, and whether search needs a new `MenuHeader` slot.
- Tests: the status mapping as a pure function (live/background/stale/none, mission not running), order, search
  filter, tap centers (lookTarget set), hidden tool on a non-shared mission, Manage team navigation.
- Release check row for the menu in `docs/release-checks.md` (root).
