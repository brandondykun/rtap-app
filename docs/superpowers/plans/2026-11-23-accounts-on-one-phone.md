# Accounts on One Phone Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Each account that signs in on the phone gets its own missions database file; the open file follows the signed-in account (or the chosen one when signed out), with a note on every switch and a picker when signed out with two or more accounts.

**Architecture:** A persisted store lists the phone's accounts and which file is each one's (the first account takes `rtap.db` by record). The single database opener in `lib/db` becomes switchable: it opens the new file, waits until it's ready, swaps, then closes the old one, and notifies the root layout, whose command context changes so every screen re-subscribes. A feature module in `features/account` ties them together: it is called at sign-in (before the sign-in is kept) and from the picker.

**Tech Stack:** Expo SDK 57, React Native 0.86, PowerSync (`@powersync/react-native`, op-sqlite), zustand persist over `expo-sqlite/kv-store`, Expo Router, Jest + RNTL.

**Spec:** `map/docs/superpowers/specs/2026-11-23-accounts-on-one-phone-design.md`

## Global Constraints

- Dependency rules (architecture spec §4): `lib/*` never imports `features/`, `stores/`, `components/` or `app/`; only `features/*/repository.ts` / `commands.ts` run SQL; `app/` routes only compose features.
- Map repo rules (`map/AGENTS.md`): semantic tokens only; commands are the only write path; the UI never imports the database library.
- No hand-written API types: use `components['schemas']['User']` / `['AuthResponse']` from `@/lib/api/schema`.
- First account's file: `rtap.db` (no rename, no copy). Later accounts: `rtap-<user id>.db`.
- Switch note copy, fixed: `Showing <new>'s missions. <previous>'s are kept on this phone.` where a name is the callsign, or the email when there is no callsign.
- Account screen line becomes exactly: `Your maps stay on this phone when you sign out.`
- Signing out, a session ending (401) and deleting the account never change the open file and never remove an account from the list.
- Never add Co-Authored-By or any trailer to commits. Never push. Don't run prettier.

## Review Focus

1. A new account signs in and its file won't open: the user must end up signed out on this phone, with the previous account's file still open and the server session told to log out, not signed in over the wrong missions.
2. A switch while a write is in flight: the old file must close only after the new one is ready and swapped in, and a failed open must leave the old one open and usable.
3. Two switches at once (a double tap in the picker, or the picker during a sign-in): they must run one after the other, never interleave the swap.
4. Signing in from the menu while a mission's map is open underneath: the map must not pop the account screens when its mission vanishes from the new file; the flow ends on the missions list.
5. An account with no callsign: its email shows in the note and the picker.

---

### Task 1: The phone's accounts

**Files:**
- Create: `src/stores/phone-accounts.ts`
- Modify: `src/stores/account.ts` (`setUser` refreshes the phone account's name)
- Test: `src/stores/phone-accounts.test.ts`, `src/stores/account.test.ts`

**Interfaces:**
- Produces:
  - `type PhoneAccount = { userId: string; publicId: string; callsign: string; email: string; file: string }`
  - `DEFAULT_DB_FILE = 'rtap.db'` is owned by `lib/db` (Task 2); this store keeps its own `FIRST_FILE = 'rtap.db'` constant and Task 2's test asserts they agree.
  - `usePhoneAccounts` (persisted, name `phone-accounts`, sync kv-store like `account.ts`, field-by-field `merge` validation): `accounts: PhoneAccount[]`, `openUserId: string | null`, `switchNote: { shown: string; kept: string } | null`.
  - Actions: `remember(user: User): PhoneAccount` (adds with a new file, or refreshes callsign/email/publicId of an existing entry, keeping its file); `setOpen(userId: string): void`; `setSwitchNote(note | null): void`.
  - Selectors: `fileOnLaunch(state): string` (open account's file, else `'rtap.db'`); `accountName(a: PhoneAccount): string` (callsign, else email); `openAccount(state): PhoneAccount | null`.
  - `adoptSignedIn(user: User | null): void` — the upgrade path: if the list is empty and someone is signed in, remember them and open them.

- [ ] **Step 1: Write the failing tests** in `src/stores/phone-accounts.test.ts`:
  - `the first account takes rtap.db, later ones get a file named from their id` — `remember(A).file === 'rtap.db'`, `remember(B).file === 'rtap-<B.id>.db'`.
  - `remembering an account again refreshes its name and keeps its file`.
  - `the file to open on launch: the open account's, else rtap.db`.
  - `an account's name is its callsign, or its email without one`.
  - `adopts the signed-in account as rtap.db's owner on upgrade, only when the list is empty`.
  - `drops invalid persisted entries` (merge keeps the valid ones).
  - In `account.test.ts`: `setUser refreshes the phone account's callsign`; `signOut and sessionEnded leave the phone accounts and the open account alone`.
- [ ] **Step 2: Run** `npx jest src/stores/phone-accounts.test.ts src/stores/account.test.ts` — Expected: FAIL (module missing).
- [ ] **Step 3: Implement** the store; in `account.ts` `setUser`, also call `usePhoneAccounts.getState().remember(user)` (only if that user is already in the list — `setUser` must never add an account; adding happens at sign-in, Task 3).
- [ ] **Step 4: Run** the same command — Expected: PASS.
- [ ] **Step 5: Commit** `feat(account): remember the accounts on this phone and their missions files`

### Task 2: A switchable database

**Files:**
- Modify: `src/lib/db/powersync-db.ts`, `src/lib/db/app-database.ts`, `src/lib/db/app-command-context.ts`, `src/app/_layout.tsx`
- Modify docs: `docs/superpowers/specs/2026-10-12-tactical-map-architecture-design.md` §5 (one file per account on the phone; link the new spec)
- Test: `src/lib/db/app-database.test.ts` (new)

**Interfaces:**
- Produces:
  - `powersync-db.ts`: `createPowerSyncAppDb(file: string): { db: AppDb; close: () => Promise<void> }` (no module singleton; `close` calls PowerSync's `close()`).
  - `app-database.ts`:
    - `DEFAULT_DB_FILE = 'rtap.db'`
    - `setInitialDatabaseFile(file: string): void` — before the first `getAppDatabase()`; ignored afterwards.
    - `getAppDatabase(): AppDb` — opens the initial file on first call (as today: synchronous, queries wait for init, setup failure logged).
    - `getOpenDatabaseFile(): string`
    - `switchAppDatabase(file: string): Promise<void>` — no-op for the open file; otherwise opens the new file, awaits `getOptional('SELECT 1')` (reject = the file can't be opened: close the new one, keep the old, rethrow), swaps, notifies, then closes the old one (errors closing are logged, not thrown). Calls are serialized: a call made while one runs waits for it.
    - `onAppDatabaseChange(listener: () => void): () => void`
  - `app-command-context.ts`: `getAppCommandContext()` returns one context per open database (a new object after a switch); `useAppCommandContext(): CommandContext` (via `useSyncExternalStore` over `onAppDatabaseChange`).
  - `_layout.tsx`: at module scope, `setInitialDatabaseFile(fileOnLaunch(usePhoneAccounts.getState()))` (the store hydrates synchronously); `CommandContextProvider value={useAppCommandContext()}`. Screens already re-run their queries when the context changes (they list `ctx` in effect deps; check the missions list and map hooks do, and fix any that don't).

- [ ] **Step 1: Write the failing tests** in `app-database.test.ts`, with `jest.mock('./powersync-db')` returning fakes that record `close` calls and can be made to fail `SELECT 1`:
  - `opens the initial file on first use`.
  - `switching opens the new file, swaps, notifies, then closes the old one` (assert order: new ready → listener → old `close`).
  - `a file that won't open leaves the old one open and rejects` (no listener call, `getOpenDatabaseFile()` unchanged, new one closed).
  - `switching to the open file does nothing`.
  - `two switches run one after the other` (start both without awaiting; the second's open starts after the first's swap).
  - `the command context changes after a switch`.
  - `lib and the phone accounts store agree on the first file` (`DEFAULT_DB_FILE === 'rtap.db'`).
- [ ] **Step 2: Run** `npx jest src/lib/db` — Expected: FAIL.
- [ ] **Step 3: Implement** the four files and the doc line.
- [ ] **Step 4: Run** `npx jest src/lib/db && npx tsc --noEmit` — Expected: PASS, no type errors.
- [ ] **Step 5: Commit** `feat(db): open one database file at a time and switch between them`
- [ ] **Step 6: Device check (the user, dev build on a phone):** after Task 3, sign in as a second account and back; the lists must switch with no error. If PowerSync can't reopen cleanly, the spec's fallback applies (store the account to open, `Updates.reloadAsync()` into the missions list); raise it before Task 4.

### Task 3: Switching accounts at sign-in

**Files:**
- Create: `src/features/account/phone-switch.ts`
- Modify: `src/features/account/after-sign-in.ts`, `src/features/account/RegisterScreen.tsx`, `src/features/account/ConfirmEmailScreen.tsx`, `src/features/account/request.ts`, `src/features/map/MapScreen.tsx`, `src/app/_layout.tsx` (launch: `adoptSignedIn`)
- Test: `src/features/account/phone-switch.test.ts`, `after-sign-in` / `RegisterScreen` / `ConfirmEmailScreen` / `MapScreen` tests

**Interfaces:**
- Consumes: Task 1's store and selectors; Task 2's `switchAppDatabase`, `getOpenDatabaseFile`.
- Produces:
  - `openAccountOnPhone(userId: string): Promise<{ switched: boolean }>` — the account must be in the list. Same file as open → `setOpen`, `{ switched: false }`. Otherwise `switchAppDatabase(file)` (throws `AccountFileError` on failure), then `clearMissionState()`, `setOpen`, and `setSwitchNote({ shown: accountName(new), kept: accountName(previous) })` when there was a previous open account.
  - `keepSignIn(res: AuthResponse): Promise<{ switched: boolean }>` — `remember(res.user)`, `openAccountOnPhone(res.user.id)`; on `AccountFileError`, `logout(res.tokens.access)` best-effort and rethrow, without calling `signedIn`; otherwise `await useAccount.getState().signedIn(res)`.
  - `clearMissionState(): void` — `useInteraction.reset()`, `usePlacing.stop()`, `useMeasure.stopMeasure()`, `useDraft.clear()`, `useQuickPlot.close()`, `useManualEntry.close()`, `useGpsAverage.stop()`, `useMenu.closeMenu()`; plus any other store holding a mission or item id (grep `stores/` for `missionId`/`itemId` and include it).
  - `class AccountFileError extends Error`; `ACCOUNT_FILE_FAILED = "Couldn't open this account's missions on this phone. Try again."` — `finish` shows it for an `AccountFileError`, `NOT_SAVED` otherwise.
  - Every sign-in path calls `keepSignIn` instead of `signedIn`: `afterSignIn`, `RegisterScreen`, `ConfirmEmailScreen`.
  - Leaving the account flow after a switch ends on the missions list: `afterSignIn` from the menu → `closeMenu()`, `router.dismissAll()` (instead of `dismiss(screens)`); Register passes `switched: '1'` to Confirm, whose `leave()` from the menu does `router.dismissAll()` then, when `screens > 1`, `router.push('/account')`. From the welcome, unchanged (`replace('/')`).
  - `MapScreen` returns to the list for a missing mission only while it is focused (`useIsFocused`), so a switch under the account screens can't pop them.

- [ ] **Step 1: Write the failing tests** (`phone-switch.test.ts`, with `@/lib/db/app-database` mocked):
  - `the first sign-in keeps rtap.db open: no switch, no note`.
  - `a second account switches to its own file and leaves a note naming both`.
  - `signing back in as the open account doesn't switch`.
  - `a file that won't open: not signed in, the server told to log out, the old account still open` (`useAccount.user` null, `logout` called with the access token, `openUserId` unchanged).
  - `a switch clears the map's in-memory state` (seed `useInteraction`/`useDraft`/`useMenu`, assert reset).
  - `an account without a callsign is named by its email in the note`.
  - `after-sign-in`: `from the menu, a switch ends on the missions list` (`router.dismissAll` called, `dismiss` not).
  - `ConfirmEmailScreen`: `after a switch, leaving from the menu ends on the list`.
  - `MapScreen`: `a missing mission doesn't navigate while the screen isn't focused`.
  - `request.finish`: `shows the account file message for an AccountFileError`.
- [ ] **Step 2: Run** `npx jest src/features/account src/features/map/MapScreen` — Expected: the new tests FAIL.
- [ ] **Step 3: Implement**; in `_layout.tsx`'s launch effect call `adoptSignedIn(useAccount.getState().user)`.
- [ ] **Step 4: Run** the same command, then `npx jest` — Expected: PASS (the full suite).
- [ ] **Step 5: Commit** `feat(account): open each account's own missions when it signs in`

### Task 4: The note on a switch, and the Account line

**Files:**
- Modify: `src/features/missions/MissionsScreen.tsx`, `src/features/account/AccountScreen.tsx`
- Test: `src/features/missions/MissionsScreen.test.tsx`, `src/features/account/AccountScreen.test.tsx`

**Interfaces:**
- Consumes: `usePhoneAccounts` `switchNote`, `setSwitchNote`.

- [ ] **Step 1: Write the failing tests:**
  - `MissionsScreen`: `shows the switch note once, as an info toast, then clears it` — with `switchNote: { shown: 'WHITE RABBIT', kept: 'GHOST' }`, expect `useToast.getState().toast?.message === "Showing WHITE RABBIT's missions. GHOST's are kept on this phone."`, kind `info`, and `switchNote` null after.
  - `MissionsScreen`: `no note when nothing switched`.
  - `AccountScreen`: the two existing assertions change to `'Your maps stay on this phone when you sign out.'`.
- [ ] **Step 2: Run** `npx jest src/features/missions/MissionsScreen src/features/account/AccountScreen` — Expected: FAIL.
- [ ] **Step 3: Implement:** a focus effect in `MissionsScreen` (`useFocusEffect`) that shows the note with `useToast.getState().show(message, 'info')` and clears it; change `SUBTITLE`.
- [ ] **Step 4: Run** the same command — Expected: PASS.
- [ ] **Step 5: Commit** `feat(missions): say whose missions are showing after a switch`

### Task 5: The picker, signed out

**Files:**
- Create: `src/features/missions/list/PhoneAccountPicker.tsx`
- Modify: `src/features/missions/list/MissionsAccountPanel.tsx` (signed-out, inside the Fold, above the prompt), `src/features/missions/list/MissionsAccountColumn.tsx` (signed-out open column, under the NOT SIGNED IN pill)
- Test: `src/features/missions/list/PhoneAccountPicker.test.tsx`, plus one assertion each in the panel and column tests

**Interfaces:**
- Consumes: `usePhoneAccounts` (`accounts`, `openUserId`, `accountName`), `openAccountOnPhone`, `AccountFileError`/`ACCOUNT_FILE_FAILED`, `useToast`.
- Produces: `PhoneAccountPicker()` — renders nothing unless signed out and `accounts.length >= 2`. A plain version until the user's designs: a row `MISSIONS OF` + the open account's name + chevron (role button, label `Missions of <name>. Choose account`), which expands a list of the other accounts (role button, label `Open <name>'s missions`). Choosing one calls `openAccountOnPhone`; while it runs the row is disabled; on `AccountFileError`, an error toast with `ACCOUNT_FILE_FAILED`. Semantic tokens, existing spacing and pill/row styles from `account-parts.tsx`.

- [ ] **Step 1: Write the failing tests:**
  - `hidden with one account`; `hidden while signed in`.
  - `signed out with two accounts: shows whose missions are open and switches to the other` (mock `openAccountOnPhone`, assert called with B's id).
  - `ignores a second tap while switching` (one call).
  - `a file that won't open shows the error toast`.
  - `an account without a callsign is listed by its email`.
  - Panel and column: `signed out with two accounts, the picker is in the account section`.
- [ ] **Step 2: Run** `npx jest src/features/missions/list` — Expected: FAIL.
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run** `npx jest && npx tsc --noEmit && npx eslint src` — Expected: all pass.
- [ ] **Step 5: Commit** `feat(missions): choose whose missions to open when signed out`
