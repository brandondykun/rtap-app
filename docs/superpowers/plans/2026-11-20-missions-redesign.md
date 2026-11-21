# Missions Screen Redesign Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** The Missions screen gets a clear account section and a clear missions section, the last-opened mission highlighted in the list instead of pinned.

**Architecture:** Sorting shrinks to Recent/Oldest (`mission-list.ts`, `settings.ts`); `MissionCard` gains a `lastOpened` variant and `PinnedMissionCard` goes; a new `MissionsAccountPanel` replaces `MissionsAccountRow`; `MissionsHeader` becomes title+count, search, New, then `ON THIS PHONE` + sort toggle; `MissionsScreen` lays them out (portrait: one scroll; landscape: account column | missions).

**Tech Stack:** Expo SDK 57, Expo Router, NativeWind, zustand, expo-clipboard, Jest + RNTL.

**Spec:** `docs/superpowers/specs/2026-11-20-missions-redesign-design.md`

## Global Constraints

- Branch `feat/missions-account-row` (map/). Commit types per `.claude/skills/commits`; no `Co-Authored-By` or other trailer; never push. Don't run prettier.
- Copy (exact): `RTAP`, `GUEST`, "Missions stay on this phone. Sign in to get a callsign your team can see.", `Sign in`, `Create account`, `Account`, `ID`, `MISSIONS`, `ON THIS PHONE`, `Recent`, `Oldest`, `Last opened`, `New`.
- Semantic tokens only; `active:opacity-60` on every Pressable; both orientations and large text work.
- Account screens opened from here use `params: { from: 'menu' }` so they return to Missions.
- Done = `npx expo lint`, `npx tsc --noEmit`, `npx jest src/features/missions src/stores` pass; full `npx jest` once at the end.

## Review Focus

1. **Accounts unavailable** (`getApiUrl()` null) → only `RTAP`; landscape left column still renders, no Account/Sign in buttons. (Task 3 test.)
2. **No callsign / unconfirmed email** → person icon + email as name; amber dot. (Task 3 tests.)
3. **Saved sort `name`/`most`** from an older version → Recent, no crash. (Task 1 test.)
4. **Searching in portrait** → account section and divider hidden; field autofocuses at the top. (Task 5 test.)
5. **Large text in the landscape left column** → it scrolls rather than clipping the Account button. (Task 5: left column is a ScrollView.)

---

### Task 1: Recent / Oldest only; time without "Opened"

**Files:** Modify `src/stores/settings.ts` (`MissionSort`, `MISSION_SORTS`), `src/features/missions/mission-list.ts` (`sortMissions`, remove `sortHeading`), `src/features/missions/format.ts` (`formatLastOpened`). Tests: `src/stores/settings.test.ts`, `mission-list.test.ts`, `format.test.ts`.

**Interfaces — Produces:** `type MissionSort = 'recent' | 'oldest'`; `sortMissions(list, sort): MissionSummary[]` (counts parameter dropped); `formatLastOpened(ts, now)` → `"22 min ago"`, `"Never opened"` for null.

- [ ] **Step 1: Failing tests**
  - mission-list: `Recent: last opened first, never opened last by name` → `['b','a','c','d']`; `Oldest: earliest opened first, never opened still last by name` → `['a','b','c','d']`. Remove Name/Most/missing-counts/sortHeading tests.
  - settings: `remembers Oldest`; `a saved Name or Most items sort falls back to Recent` (rehydrate/`pick` path the file already tests for other fields).
  - format: `formatLastOpened(now - 22*MINUTE, now)` → `'22 min ago'`; null → `'Never opened'`.
- [ ] **Step 2:** they fail.
- [ ] **Step 3: Implement.** `MISSION_SORTS = ['recent','oldest']`. `formatAgo` gains an optional verb (no leading space when absent).
- [ ] **Step 4:** tests + tsc (fix callers: MissionsScreen passes no counts; temporarily keep the screen compiling).
- [ ] **Step 5: Commit** `feat(missions): sort by Recent or Oldest only`.

### Task 2: The last-opened card variant

**Files:** Modify `src/features/missions/list/MissionCard.tsx`, `MissionSwipeRow.tsx` (drop `fill`); delete `PinnedMissionCard.tsx`, `CategoryCounts.tsx`'s `StatsRow` if unused. Test: `list/cards.test.tsx`.

**Interfaces — Produces:** `MissionCard(props: CardProps & { lastOpened?: boolean })`; testID `mission-card-last-opened` on the highlighted card's badge.

- [ ] **Step 1: Failing tests** (replace the PinnedMissionCard block):
  - `last opened: amber border, warm fill, LAST OPENED badge and amber chevron` → badge text `Last opened`, card className contains `border-accent` and `bg-accent-subtle`.
  - `plain card: no badge, the time and the grid square` → `'22 min ago'` and `'18S UJ'` as separate Texts (square `font-mono-bold`).
- [ ] **Step 2:** fail.
- [ ] **Step 3: Implement.** Thumb `h-16 w-16 rounded-xl`; name row `flex-row items-center gap-2` with the name (`numberOfLines={1}`, `shrink`) and badge (`rounded-md bg-accent-subtle px-2 py-0.5`, amber dot + `font-mono-bold text-xs tracking-[2px] text-accent` uppercase); second line `Text` nesting time + ` · ` + square span; chevron `colors.accent` when lastOpened. Plain: `border-border bg-surface-raised`.
- [ ] **Step 4:** tests.
- [ ] **Step 5: Commit** `feat(missions): last opened is a highlighted card in the list`.

### Task 3: The account panel

**Files:** Create `src/features/missions/list/MissionsAccountPanel.tsx` + `.test.tsx`; delete `MissionsAccountRow.tsx` + test; add `initials(callsign: string): string` in `src/features/missions/format.ts` (tested in `format.test.ts`).

**Interfaces — Produces:** `MissionsAccountPanel({ landscape }: { landscape: boolean })`; testIDs `missions-account` (root), `account-status-dot`; `RTAP` brand text rendered by the panel in both orientations.

- [ ] **Step 1: Failing tests**
  - `initials`: `'WHITE RABBIT'→'WR'`, `'VIPER 1'→'V1'`, `'hawk'→'HA'`, `'  '→''`.
  - signed in: callsign `WHITE RABBIT`, email, `UQRT-9HKU`; dot className `bg-success`; pressing `Account` → `push('/account')`; pressing the ID chip calls `Clipboard.setStringAsync('UQRT-9HKU')` (mock `expo-clipboard`).
  - unconfirmed → dot `bg-accent`.
  - no callsign → email shown as the name, no initials.
  - signed out: `GUEST`, the copy line; `Sign in` → `push({ pathname: '/account/sign-in', params: { from: 'menu' } })`; `Create account` → `push({ pathname: '/account/register', params: { from: 'menu' } })`.
  - accounts unavailable (`EXPO_PUBLIC_API_URL=''`) → `RTAP` only, no `GUEST`, no `Account`.
  - landscape: Account button rendered at the bottom (after the profile in tree order).
- [ ] **Step 2:** fail.
- [ ] **Step 3: Implement.** Portrait: row of RTAP centred with `Account ›` absolute right (signed in only), then avatar (80pt `rounded-2xl bg-surface-raised`, initials `font-mono-bold text-3xl`; signed out `border-2 border-dashed border-border` + `account-outline`) beside the text column; signed-out buttons in a row under the copy. Landscape: RTAP centred, avatar above text, `flex-1` spacer, then `Account ›` (outlined full-width) or `Sign in ›` (full-width, `border-accent bg-accent-subtle`) + `Create account`. Callsign `font-mono-bold text-3xl tracking-[4px] uppercase`; GUEST same in `text-text-muted`. ID chip copies with the AccountScreen pattern (check for 2 s).
- [ ] **Step 4:** tests, lint, tsc.
- [ ] **Step 5: Commit** `feat(missions): account panel for who is signed in`.

### Task 4: The missions header

**Files:** Modify `src/features/missions/list/MissionsHeader.tsx` + test.

**Interfaces — Produces:** `MissionsHeader({ count, showControls, sort, onSort, query, onQuery, onNew, extra })` (`landscape`/`subtitle` removed).

- [ ] **Step 1: Failing tests** (rewrite the file's tests):
  - `MISSIONS with the count beside it` → `MISSIONS` and `5`.
  - `ON THIS PHONE and a sort button that toggles Recent and Oldest` → press `Sort: Recent` → `onSort('oldest')`; with `sort='oldest'` label `Oldest`.
  - `while searching: the field and Cancel replace the sort row; search button hidden`.
  - `no missions: no count, no controls, no ON THIS PHONE`.
  - keep: dev button sits beside MISSIONS.
- [ ] **Step 2:** fail.
- [ ] **Step 3: Implement.** Row: `MISSIONS` (`text-3xl font-bold uppercase tracking-widest`) + count (`font-mono text-base text-text-muted`) + extra, spacer, search (icon-only 48pt, no border), New. Second row: `ON THIS PHONE` (`font-mono-bold text-sm tracking-[4px] text-text-muted`) and the sort Pressable (`swap-vertical` icon, label, `chevron-down`, accessibilityLabel `Sort: <label>`), or the search field + Cancel.
- [ ] **Step 4:** tests.
- [ ] **Step 5: Commit** `feat(missions): header with count, ON THIS PHONE and the sort toggle`.

### Task 5: Lay out the screen

**Files:** Modify `src/features/missions/MissionsScreen.tsx` + test.

**Interfaces — Consumes:** Tasks 1–4.

- [ ] **Step 1: Failing tests** (replace pinned/account-row tests; keep callsign, delete, rename, dev, search-filter tests updated):
  - `lists every mission by Recent, the last opened one highlighted and not pinned` (order by testIDs/names; exactly one `Last opened`).
  - `Oldest reverses the list and is remembered`.
  - `portrait: account panel, divider, then the missions header, all in one scroll` (all inside the FlatList header).
  - `portrait search hides the account panel`.
  - `landscape: account column on the left, missions on the right` (`missions-account-column` contains `missions-account`; list beside it).
  - `no missions yet: the account panel above the empty state`.
- [ ] **Step 2:** fail.
- [ ] **Step 3: Implement.** Portrait: FlatList `ListHeaderComponent` = (not searching: panel + `h-px bg-border-subtle` divider with vertical margins) + header; padding top `insets.top`, sides 16. Landscape: row of `ScrollView testID="missions-account-column"` (width `Math.round(width * 0.32)`, `border-r border-border-subtle`, contentContainer `flexGrow:1`, bottom inset) and a `flex-1` column with header + list. Highlight `pinnedMission(all)?.id` via `lastOpened`. Remove the "Your other missions…" empty text. Empty state: panel (+ divider in portrait) above header and EmptyState.
- [ ] **Step 4:** missions + stores tests, lint, tsc; full `npx jest`.
- [ ] **Step 5: Commit** `feat(missions): account and missions sections`.
