# Missions screen redesign — design

Short design. Approved by the owner 2026-11-20 from their four mockups (signed in / signed out × portrait / landscape).
Replaces the account row of `2026-11-20-missions-account-row-design.md` (unmerged branch `feat/missions-account-row`,
which this builds on).

## Why

The Missions screen is home. It should have a clear account section (who you are, or an invitation to sign in) and a
clear missions section, with the last-opened mission simply part of the list instead of a big pinned card.

## What

**Account section**
- Small `RTAP` centred at the top, exactly as on Sign in (`font-mono-bold text-base tracking-[6px] text-text-muted`).
  No ◆ RTAP mark.
- Signed in: a rounded square with the callsign's initials (person icon when there is no callsign) and a status dot,
  green when the email is confirmed, amber when not; the callsign large in mono capitals (the email when there is no
  callsign); the email; an `ID UQRT-9HKU` chip that copies the public ID (check icon briefly after copying).
  **Account ›** opens `/account`: portrait in the top-right corner (in place of the mockup's gear), landscape at the
  bottom of the left column. Tapping the profile also opens Account.
- Signed out: a dashed square with a person icon, `GUEST` (muted), "Missions stay on this phone. Sign in to get a
  callsign your team can see.", **Sign in ›** (amber outline, warm fill) and **Create account** (text). Both open the
  account screens from the menu path so they return to Missions.
- Accounts unavailable in this build: only `RTAP` shows.

**Missions section**
- Header: `MISSIONS` with the count beside it (`5`), search, **+ New**. No pencil, no sort chips.
- Under it: `ON THIS PHONE` and a sort button (sort icon, label, chevron) that toggles **Recent** ↔ **Oldest**. The
  Name and Most items sorts are removed; a saved one falls back to Recent.
- One list. The last-opened mission sorts with the others but is highlighted: amber border, warm fill, a
  `• LAST OPENED` badge after the name, amber chevron. The big pinned card goes.
- Card: square thumbnail, name, "22 min ago · **11S NV**" (no "Opened"; grid square in bold mono), counts.

**Layout**
- Portrait: everything scrolls as one; a divider between the account section and Missions. While searching the
  account section hides so the field sits at the top.
- Landscape: a fixed left column (about a third of the width) for the account section, a vertical divider, missions on
  the right.

**Kept**: swipe for Edit and Delete, the swipe hint, the No missions yet state (account section above it), the dev menu.

## Approaches

One sensible way: rebuild the screen's pieces in place (account panel, header, card variant) on the existing list.
A separate home screen was not considered: the mockups are the Missions screen.

## Builder's calls

- Time wording keeps today's scale ("22 min ago", "8 d ago", a date past a week), just without "Opened".
- Oldest reverses Recent among opened missions; never-opened missions stay last in both.
- Initials: first letters of the first two words, or the first two characters of a one-word callsign.
