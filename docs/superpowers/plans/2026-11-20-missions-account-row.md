# Missions Account Row Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** The Missions screen shows who is signed in (or prompts sign-in) in a compact row, and the recent mission card is smaller to make room.

**Architecture:** A new `MissionsAccountRow` component reads `useAccount` and routes to Account or Sign in. `MissionsScreen` places it above the recent mission (portrait: in the list header; landscape: top of the left column) and the pinned card's thumbnail gets shorter / stops filling the column.

**Tech Stack:** Expo SDK 57, Expo Router, NativeWind, zustand, Jest + React Native Testing Library.

**Spec:** `docs/superpowers/specs/2026-11-20-missions-account-row-design.md`

## Global Constraints

- map/ `main` (V2). Commit types per `.claude/skills/commits`; no `Co-Authored-By` or other trailer; never push.
- Copy (exact): "Not signed in", "Sign in", "Free", "Confirm your email".
- Semantic color tokens only (styling skill); `active:opacity-60` on every `Pressable`; large text and both orientations work.
- No account state may change local missions or settings.
- Done = `npx expo lint`, `npx tsc --noEmit`, `npx jest src/features/missions src/features/account` pass (full `npx jest` once at the end).

## Review Focus

1. **Accounts unavailable** (`getApiUrl()` null) → no row at all, screen as today. (Task 1 test.)
2. **No missions yet** → the row still shows above the empty state, so a new user can sign in. (Task 2 test.)
3. **Large text** → the email wraps or truncates (`numberOfLines={1}`) without pushing "Sign in" / the chevron off screen. (Task 1: the row's text column is `flex-1 shrink`.)
4. **Sign in from Missions returns to Missions** → `from: 'menu'` (afterSignIn dismisses the account screens, landing back on Missions; closing the menu is a no-op there). (Task 1 test asserts the push params.)
5. **Landscape with a long list** → the left column (row + card) doesn't clip; the card takes its natural height. (Task 2 test asserts the card isn't `fill`.)

---

### Task 1: The account row

**Files:**
- Create: `src/features/missions/list/MissionsAccountRow.tsx`
- Test: `src/features/missions/list/MissionsAccountRow.test.tsx`

**Interfaces:**
- Produces: `MissionsAccountRow(): JSX.Element | null` (no props; reads `useAccount`, `useProfile` callsign is NOT used — the account's `preferred_callsign` is shown).
- Consumes: `useAccount` (`src/stores/account.ts`), `getApiUrl` (`src/lib/api/config.ts`), `useRouter` (expo-router), `Icon`.

- [ ] **Step 1: Failing tests** (mock `expo-router`'s `useRouter` like `src/features/landing/LandingScreen.test.tsx` does):
  - `signed out: "Not signed in" and "Sign in"; pressing opens Sign in from the menu` → `push({ pathname: '/account/sign-in', params: { from: 'menu' } })`; accessibility role button, label contains "Sign in".
  - `signed in: email, then "VIPER 1 · Free"; pressing opens Account` → `push('/account')`.
  - `signed in without a callsign: second line is "Free"`.
  - `unconfirmed: second line "Confirm your email" in amber` (className contains `text-accent`).
  - `hidden when accounts aren't available` (set `process.env.EXPO_PUBLIC_API_URL` to `''` for the test, restore after) → renders nothing.
- [ ] **Step 2:** `npx jest src/features/missions/list/MissionsAccountRow` → fails (module not found).
- [ ] **Step 3: Implement** a full-width Pressable card row (`rounded-2xl border border-border bg-surface-raised px-4 py-3`, `active:opacity-60`, `min-h-14`): `account-circle-outline` icon (muted when signed out, accent when signed in), a `flex-1 shrink` text column (first line `text-base text-text`, `numberOfLines={1}`; second line `text-sm text-text-muted`), and on the right either amber bold "Sign in" + chevron (signed out) or a muted chevron (signed in).
- [ ] **Step 4:** tests pass; lint + tsc.
- [ ] **Step 5: Commit** `feat(missions): account row with who is signed in`.

### Task 2: Place the row and shrink the recent mission

**Files:**
- Modify: `src/features/missions/MissionsScreen.tsx` (list header ~L118-131, landscape columns ~L180-188, empty state ~L178), `src/features/missions/list/PinnedMissionCard.tsx` (thumbnail `aspectRatio`, `fill`)
- Test: `src/features/missions/MissionsScreen.test.tsx` (extend), `src/features/missions/list/cards.test.tsx` (update if it asserts the old aspect ratio)

**Interfaces:**
- Consumes: `MissionsAccountRow` from Task 1.

- [ ] **Step 1: Failing tests** in `MissionsScreen.test.tsx`:
  - `portrait: the account row sits above the recent mission` (both rendered; the row's testID `missions-account-row` comes before the pinned card in the tree).
  - `landscape: the account row tops the left column and the recent card no longer fills it` (row inside `pinned-column`; the pinned card is rendered without `fill`).
  - `no missions yet: the account row shows above the empty state`.
- [ ] **Step 2:** they fail.
- [ ] **Step 3: Implement:** portrait — `<MissionsAccountRow />` first in `ListHeaderComponent` with `mb-3`; landscape — at the top of `pinned-column` with a gap above the card, and render `PinnedMissionCard` without `fill` (natural height); empty state — the row above `EmptyState` with the same side padding. `PinnedMissionCard` thumbnail `aspectRatio: 2.5` → `3.5` (shorter). Add `testID="missions-account-row"` to the row's Pressable in Task 1's file if not already there.
- [ ] **Step 4:** missions + account tests, lint, tsc; then full `npx jest` once.
- [ ] **Step 5: Commit** `feat(missions): account row above a smaller recent mission`.
