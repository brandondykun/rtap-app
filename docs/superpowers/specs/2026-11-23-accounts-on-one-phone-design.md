# Accounts on one phone: whose missions are open

## Why

Before sync ships, the phone has to know whose missions are whose. Today every mission and map item sits in one
database file (`rtap.db`) with no owner. That is fine while nothing leaves the phone, but once an account with a plan
syncs, the phone must never upload one account's missions under another. Most people will only ever have one account;
this is for the few who have two (a shared phone, a work and a personal account), and it has to be right before 2.0.

The rule from the accounts design still holds: **local first.** An account never gets in the way of using the app on
the phone, and signing out never removes anyone's missions.

## The user's decisions

- Signing in only says who you are. Missions upload and can be shared only once the account is on a plan
  (subscriptions and sync are a later step).
- **Missions belong to an account on the phone from sign-in, before any plan.** At the first sign-in on a phone, the
  missions already there join that account automatically. From then on, a mission belongs to the account it was
  created under. Nothing leaves the phone until that account buys a plan, and then only its own missions upload.
- Two accounts on one phone that never sync are still kept apart.
- Signing out leaves the missions on the phone.
- With no one signed in, the user chooses which account's missions they are looking at.
- **Approach A: one database file per account** (chosen over one file with an owner column on every row).

## Approaches

- **A. One database file per account (chosen).** Each account that has signed in on the phone gets its own file; the
  missions screen shows whichever is open. Separation is structural: a query can't reach another account's file.
  It matches PowerSync's model of one user per database, so later sync connects only the open account's file and its
  upload queue can only ever hold that account's changes. Cost: switching account closes one database and opens
  another (the screens reload for a moment); moving a mission between accounts would be a copy between files (not
  wanted now).
- **B. One file, an owner column on every row.** Every list, search and map query filters by the selected account,
  and the upload queue would hold every account's changes, so the app and server would both have to hold back the
  wrong ones. Rejected: a forgotten filter leaks or edits another account's missions.
- **Per-account folders.** A with extra steps; dropped.

## Goals

1. The phone remembers each account that has signed in on it, and which database file is that account's.
2. The first account to sign in on a phone takes over the missions already there.
3. Signed in: the signed-in account's missions are open. Signing in as an account switches to its missions.
4. Signed out: the account last open stays open; with two or more accounts on the phone, the user can switch between
   them from the missions screen.
5. Signing out, a session ending, or the account being deleted on the server never removes the account's missions
   from the phone, and the account stays in the list.
6. Ready for sync: nothing in this step uploads, but the structure means a later sync step connects only the open,
   signed-in, subscribed account's file.

## Non-goals

- Subscriptions, plans, sync, sharing (later steps).
- Removing an account and its missions from the phone (likely needed later; the structure allows it).
- Moving or copying missions between accounts.
- A "no account" space after the first sign-in (see the calls below).

## How it works

### The list of accounts on the phone

A persisted list, separate from the sign-in itself (which is forgotten on sign-out):

- One entry per account that has signed in or registered on this phone: the server's user id (the key), public ID,
  callsign and email (for the picker; refreshed whenever the app fetches the signed-in user), and the database file
  name.
- The account whose missions are open (the selected account).

An account is added the moment sign-in or registration succeeds, including restoring an account scheduled for
deletion (same user id, same entry).

### Database files

- **No account has ever signed in:** `rtap.db`, as today.
- **The first account to sign in on the phone** is given `rtap.db`. The file is not renamed or copied; the list just
  records that it is theirs. That is how "the missions already there join the first account" happens, with nothing to
  go wrong mid-copy.
- **Every later account** gets a new file named from its user id (e.g. `rtap-<user id>.db`), empty to start.
- **Upgrading a phone that is already signed in** (development builds only; accounts haven't shipped): on first launch
  with this change, if someone is signed in and the list is empty, they are recorded as the owner of `rtap.db`.

Everything in the file goes with the account: missions, map items, overlays, and the per-phone view state tables
(last opened, hidden items). Phone-wide things stay phone-wide: settings (theme, units, sort, the folded account
section), the phone's callsign, map position, location.

### Which file is open

| State | Open file |
|-------|-----------|
| No account has ever signed in | `rtap.db` |
| Signed in | that account's |
| Signed out | the selected account's (the last one open) |

- **Signing in** as an account other than the one open switches to its file (creating it if new).
- **Signing out, a session ending (401 on refresh), deleting the account:** nothing switches. The account's missions
  stay open and editable on the phone, exactly as now.
- **Creating a mission while signed out** puts it in the open account's file, so it belongs to that account.

### Switching

Switching is rare (only people with two accounts), so it can be a short reload rather than anything clever:

1. Leave any open mission: go back to the missions list.
2. Clear the in-memory state that refers to the old file's missions or items (selection, drafts, placing, measuring,
   quick plot, GPS averaging, menus).
3. Wait for writes in flight, close the database, open the other file.
4. The missions list reloads from the new file.

**If the file can't be opened** (on sign-in or from the picker): nothing switches. On sign-in, the new account's file
is opened before the sign-in is kept; if that fails, the app signs out on this phone and shows an error, so it is never
signed in as one account with another account's missions open. From the picker, the open account stays open, with an
error.

**If closing and reopening inside the running app proves unreliable** (the spike's job to find out): switching
becomes a quick restart of the app into the missions list, with the account to open stored for that launch. Same
result for the user, a slightly longer pause.

All database access already goes through one shared opener (`getAppDatabase` in `src/lib/db/app-database.ts`, used
by the command context), so that opener becomes the one place that knows which file is open and how to swap it.
Screens that hold query results reload when the database changes.

### The note on a switch (the user's decision)

- Whenever the open account changes (signing in as another account, or the picker), the missions list shows a short
  note once: "Showing WHITE RABBIT's missions. GHOST's are kept on this phone." (callsigns, or emails when there's no
  callsign). It names the account that was open before, so an empty list never reads as missions deleted.
- Never shown when nothing switched (the first sign-in, signing back in as the account already open, signing out).
- The Account screen's line "Your maps stay on this phone, signed in or not." becomes "Your maps stay on this phone
  when you sign out." The ON THIS PHONE header stays.
- How the note looks (toast or a line in the list) follows the app's existing patterns; the copy is fixed above.

### The picker

- Shown only when signed out **and** two or more accounts are on the phone. One account (the common case): nothing
  new appears.
- Lives in the missions screen's account section (the signed-out state, portrait panel and landscape column), showing
  whose missions are open, with a way to choose another account (callsign, or email when there's no callsign).
- Signed in: no picker; you sign out to switch.
- **The look is the user's to decide:** they will provide designs, as with the account section. Until then the
  builder can lay out a plain version that fits the section.

## Callsigns per account (the user's decision, added 2026-11-23)

Found in review: the phone had one callsign shared by every account, and Create account sent it as the new account's,
so a second account got the same callsign and the picker listed the same name twice. The user chose both fixes:

- **The picker shows the email under the callsign** on the open row and on every row in the list (just the email when
  an account has no callsign). The email is what is unique; a created date was considered and rejected (nobody
  remembers it).
- **The callsign belongs to the account.**
  - The phone's callsign is always the open account's. Each account on the phone keeps its own callsign; switching
    accounts switches the phone's callsign to the incoming account's (empty if it has none).
  - Editing the callsign while signed out changes the open account's. Each account's unsent callsign edit waits for
    that account's next sign-in; another account signing in no longer drops it.
  - **Create account shows a callsign field when another account is already on this phone,** prefilled with the
    current callsign and editable (optional, same rules as the callsign screen). With no account on the phone yet it
    stays as today: the phone's callsign goes along unseen.
  - After a sign-in that switched accounts, the "Callsign set to … from your account" toast is not shown (the switch
    note already says whose missions and name are showing).
  - With one account nothing changes.

## Calls I made (correct any)

- **No "no account" space after the first sign-in.** Once an account owns `rtap.db`, signed-out use always works in
  one of the phone's accounts. A separate "no account" pile would bring back unowned missions, which is the gap
  being closed.
- **Signed in means locked to that account.** To look at another account's missions, sign out first.
- **Deleted accounts keep their missions on the phone** and stay in the picker (local first). Removing them is the
  later "remove from this phone" step.
- **The first account takes `rtap.db` by record, not by renaming the file.**
- **Switching opens the new file before the sign-in is kept**, and a file that won't open undoes the sign-in on this
  phone, so a cross-account write can't happen.
- **A restart is the fallback for switching** if an in-app swap isn't reliable.

## Later, for the sync step (recorded so this doesn't block it)

- PowerSync connects only when the open account is signed in and on a plan, and only to that account's file.
- The local-only → synced switch and the one-time copy of local rows run per file, when that account's plan starts.
- Signing out disconnects without clearing (`disconnect`, never `disconnectAndClear`), so missions stay on the phone.
- The server already refuses an upload of a mission owned by someone else; with one file per account the app should
  never send one.

## Constraints

- Map repo rules (`map/AGENTS.md`): semantic tokens, commands as the only write path, the UI never imports the database
  library.
- No hand-written API types.
- Never add Co-Authored-By or any trailer to commits.
- Lands on map/ `main` for 2.0; never released on its own.

## Left to the builder

- Where the list of accounts is stored (a persisted store like the others) and its exact shape.
- How screens learn the database changed (a version or key that remounts the data providers is fine).
- Confirming PowerSync closes one file and opens another cleanly in the app (a short spike first).
- The file name format for later accounts.

## Testing

- First sign-in on a phone with missions: they are that account's; signing out keeps them open.
- A second account signs in: it starts empty; the first account's missions are untouched.
- Signed out with two accounts: the picker switches, and each shows only its own missions.
- One account: no picker.
- Creating a mission signed out lands in the open account.
- Signing in as the other account switches; signing back in as an account already on the phone reopens its file.
- Session ended, sign out, delete account: nothing switches, nothing removed.
- Switching mid-mission returns to the list with no leftover selection or draft.
- The note shows once after a switch, naming both accounts, and never when nothing switched.
- Upgrade with someone already signed in: they own `rtap.db`.
