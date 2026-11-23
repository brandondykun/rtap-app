# Callsign per Account Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Each account on the phone keeps its own callsign (the phone's callsign follows the open account), the picker shows each account's email under its callsign, and Create account lets a second account pick its own callsign.

**Architecture:** `PhoneAccount.callsign` (Task 1 of the accounts-on-one-phone plan) becomes the account's callsign on this phone. A store subscription keeps the open entry in step with the phone's callsign (`useProfile.callsign`); a switch sets the phone's callsign from the incoming entry. The account store's single pending callsign edit becomes one per account.

**Tech Stack:** Expo SDK 57, React Native 0.86, zustand persist, Expo Router, Jest + RNTL.

**Spec:** `map/docs/superpowers/specs/2026-11-23-accounts-on-one-phone-design.md`, section "Callsigns per account".

## Global Constraints

- The phone's callsign is always the open account's; with no account on the phone, behaviour is unchanged.
- Switching accounts sets the phone's callsign to the incoming account's (null when it has none). The first sign-in on a phone (no previous open account) does not change the phone's callsign.
- An unsent callsign edit belongs to one account and waits for that account's next sign-in; another account signing in never drops it.
- Create account shows the callsign field only when `usePhoneAccounts.accounts.length >= 1`; prefilled with the phone's current callsign; optional; validated with `normalizeCallsign` (`@/lib/identity/callsign`).
- After a sign-in that switched accounts, no "Callsign set to … from your account" toast.
- Picker rows: callsign, then the email on a second, smaller, muted line; just the email when there is no callsign.
- Persisted stores keep loading old data: the old `pendingCallsign: { userId, value } | null` migrates into the new per-account shape.
- Semantic tokens; no hand-written API types; never add Co-Authored-By or any trailer to commits; never push; don't run prettier.

## Review Focus

1. A signed-out callsign edit on account A, then B signs in and out, then A signs in: A's edit must reach A's account, not be dropped or sent to B.
2. Switching from the picker while signed out: the map's callsign must change to the incoming account's at once.
3. Old persisted `pendingCallsign` from before this change: must survive as that account's pending edit.
4. An account with no callsign on the server and none on the phone entry: after switching to it the phone has no callsign (and the first-launch callsign card must not reappear).
5. Registering a second account with the callsign field cleared: the new account gets no callsign and the phone's becomes empty after the switch.

---

### Task 1: The picker shows the email

**Files:**
- Modify: `src/features/missions/list/PhoneAccountPicker.tsx`
- Test: `src/features/missions/list/PhoneAccountPicker.test.tsx`

- [ ] **Step 1: Failing tests:** `two accounts with the same callsign are told apart by their emails` (both emails on screen once expanded; the open row shows the open account's email); `an account without a callsign shows only its email` (email once, no blank line). Accessibility labels stay as they are but include the email when there is a callsign: `Missions of <callsign>, <email>. Choose account` and `Open <callsign>, <email>'s missions` → use `Open missions of <callsign>, <email>` (update the existing tests).
- [ ] **Step 2: Run** `npx jest src/features/missions/list/PhoneAccountPicker` — Expected: FAIL.
- [ ] **Step 3: Implement** a two-line row (callsign in the existing style; email `text-xs text-text-muted`, one line, truncated).
- [ ] **Step 4: Run** the same — Expected: PASS.
- [ ] **Step 5: Commit** `feat(missions): show each account's email in the picker`

### Task 2: The callsign follows the open account

**Files:**
- Modify: `src/stores/account.ts` (per-account pending edits), `src/features/account/callsign-sync.ts`, `src/features/account/phone-switch.ts`, `src/stores/phone-accounts.ts` (an action to set an entry's callsign)
- Test: `src/stores/account.test.ts`, `src/features/account/callsign-sync.test.ts`, `src/features/account/phone-switch.test.ts`

**Interfaces:**
- `account.ts`: `pendingCallsigns: Record<string, string>` replaces `pendingCallsign`; `setPendingCallsign(userId: string, value: string | null)` (null removes that account's). `merge` migrates an old persisted `pendingCallsign: { userId, value }` into the record; invalid entries dropped. `signedIn` no longer drops another account's pending edit.
- `phone-accounts.ts`: `setAccountCallsign(userId: string, callsign: string): void` (empty string = none).
- `callsign-sync.ts`: `pendingFor(userId)` reads the record; `saveCallsign` signed out with an open account records a pending edit for that account (signed in: as today, for the signed-in account). `reconcileCallsign(user, opts?: { quiet?: boolean })` — `quiet` suppresses the "Callsign set to …" toast.
- `phone-switch.ts`: after a switch, `useProfile.getState().setCallsign(<incoming entry callsign or ''>)` without marking the first-launch card as needed again (setCallsign already marks it answered; that is fine). `keepSignIn` passes `quiet: true` to `reconcileCallsign` when it switched (move the call into `keepSignIn` or return `switched` to `afterSignIn`, whichever keeps one place calling it).
- A subscription (set up once, alongside the store wiring, e.g. in `phone-switch.ts` module scope or `_layout`) keeps the open entry's callsign equal to `useProfile.callsign` whenever it changes.

- [ ] **Step 1: Failing tests:**
  - `account.test.ts`: `keeps each account's pending callsign; another account's sign-in leaves it`; `migrates the old single pending callsign`.
  - `callsign-sync.test.ts`: `a callsign edited while signed out waits for that account's next sign-in` (A open signed out → saveCallsign → B signs in and out → A signs in → PATCH sent with A's value, while signed in as A); `a sign-in that switched accounts sets the callsign without a toast`.
  - `phone-switch.test.ts`: `switching sets the phone's callsign to the incoming account's`; `switching to an account with no callsign clears the phone's`; `the first sign-in keeps the phone's callsign`; `editing the callsign updates the open account's entry`.
- [ ] **Step 2: Run** `npx jest src/stores/account src/features/account` — Expected: the new tests FAIL.
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run** the same, then `npx jest && npx tsc --noEmit && npx eslint src` — Expected: PASS.
- [ ] **Step 5: Commit** `feat(account): each account keeps its own callsign on this phone`

### Task 3: Create account asks for a callsign when the phone already has an account

**Files:**
- Modify: `src/features/account/RegisterScreen.tsx`
- Test: `src/features/account/RegisterScreen.test.tsx`

- [ ] **Step 1: Failing tests:** `no account on the phone: no callsign field, the phone's callsign is sent` (unchanged behaviour, assert the body); `an account already on the phone: a callsign field prefilled with the phone's callsign, and the edited value is sent`; `an invalid callsign shows the callsign screen's error and sends nothing`; `a cleared callsign sends an empty callsign`.
- [ ] **Step 2: Run** `npx jest src/features/account/RegisterScreen` — Expected: FAIL.
- [ ] **Step 3: Implement:** reuse the existing callsign input and its error copy from the callsign screen (`src/app/callsign.tsx` and the component it uses); label `CALLSIGN`, helper `What your team sees on this account.`; placed after the email field.
- [ ] **Step 4: Run** the same, then `npx jest && npx tsc --noEmit && npx eslint src` — Expected: PASS.
- [ ] **Step 5: Commit** `feat(account): choose a callsign when adding another account`
