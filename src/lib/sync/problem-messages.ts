import type { SyncProblem } from './problems';

/** What the caller knows about the row: `noun` is unit, point, line, polygon, overlay or mission; `max` the field limit. */
export type ProblemNames = { mission: string; item: string | null; noun: string; max?: number };

export type ProblemMessage = { what: string; fix: string };

const UNKNOWN_FIX = 'Your change is kept on the server. Try the change again, or contact support if it keeps happening.';

/** How to replace a row whose stored values are damaged, by its table (a mission can't be drawn again). */
function remake(p: SyncProblem): string {
  switch (p.table) {
    case 'missions':
      // Renaming sets its edit time; nothing the app does sets its created time again.
      return p.field === 'updated_at' ? 'Rename it to sync it.' : 'Contact support to repair it.';
    case 'overlays':
      return 'Delete it and make it again.';
    case 'map_item_overlays':
      return 'Take it out of the overlay and add it again.';
  }
  return 'Delete it and draw it again.';
}

/** What went wrong with a row and what the person can do about it. */
export function problemMessage(p: SyncProblem, names: ProblemNames): ProblemMessage {
  const lead = names.item === null ? `The mission "${names.mission}"` : `The ${names.noun} "${names.item}" in "${names.mission}"`;
  const item = names.item ?? names.mission;
  switch (p.code) {
    case 'too_long':
      switch (p.field) {
        case 'name':
          // The limit is unknown until the phone gets a sync pass.
          return { what: names.max === undefined ? `${lead} has a name that's too long.` : `${lead} has a name over ${names.max} characters.`, fix: 'Shorten its name to sync it.' };
        case 'notes':
          return { what: names.max === undefined ? `${lead} has notes that are too long.` : `${lead} has notes over ${names.max} characters.`, fix: 'Shorten its notes to sync it.' };
        case 'geometry':
          return { what: `${lead} has too many points to sync.`, fix: 'Simplify its shape, or split it into smaller ones.' };
        case 'style':
          return { what: `${lead} has a style too large to sync.`, fix: 'Reset its style to sync it.' };
      }
      break;
    case 'invalid_json':
      return { what: p.field ? `${lead} has damaged ${p.field} data.` : `${lead} has damaged data.`, fix: 'Delete it and draw it again.' };
    case 'missing':
      if (p.field === 'name') return { what: `${lead} has no name.`, fix: 'Name it to sync it.' };
      if (p.field === 'sort_order') return { what: `${lead} has a damaged place in the overlay list.`, fix: remake(p) };
      return { what: p.field ? `${lead} has damaged ${p.field} data.` : `${lead} has damaged data.`, fix: remake(p) };
    case 'out_of_range':
      return { what: `${lead} has a damaged place in the overlay list.`, fix: remake(p) };
    case 'invalid_time':
      return { what: `${lead} has a damaged date.`, fix: remake(p) };
    case 'restore_refused':
      // A row restored from a file's originals and refused again: its originals stay on the phone, hidden. Try again
      // (retryRestore) restores it once more, and so does the next app update (retryRefusedRestores). Most likely a bug,
      // already reported to us.
      return { what: `${lead} didn't sync. It's saved on this device.`, fix: "Tap Try again. If it still doesn't sync, we've been told and an update will fix it." };
    case 'operation_too_large':
      // The server refused the change: it's dropped from the upload queue and its row is marked here until the person
      // makes it smaller (a later change that fits uploads and clears the mark).
      return { what: `${lead} is too large to sync.`, fix: 'Make it smaller (fewer points or shorter notes), or split it.' };
    case 'row_deleted':
      return { what: `Your change to "${item}" wasn't saved: someone deleted it.`, fix: 'Add it again if you still need it.' };
    case 'mission_deleted':
      return { what: `Your change wasn't saved: "${names.mission}" was deleted.`, fix: 'Your copy is kept on this device.' };
    case 'edited_while_lapsed':
      // Set aside by the server (a shared mission edited while the subscription had ended): the connector copied the
      // mission first, so the changes are in its lapsed copy, named "<name> (copy)".
      return {
        what: 'Changed while your subscription had ended.',
        fix: `Your changes are in ${names.mission} (copy); shared missions can't be changed without a subscription.`,
      };
    case 'mission_not_running':
      // Set aside by the server (a member's edit to a mission its host had stopped): the connector copied the mission
      // first, so the changes are in a copy, named "<name> (copy)", on this phone only.
      return {
        what: "Changed while the mission wasn't running.",
        fix: `Your changes are in ${names.mission} (copy), on this device only. A mission can't be changed while its host has it stopped.`,
      };
    case 'no_entitlement':
      // Set aside by the server (shared with no subscription or Op Pass, so it never took the mission): the connector
      // made it personal again, every change kept.
      return {
        what: `"${names.mission}" wasn't shared: sharing needs a subscription or an Op Pass.`,
        fix: 'It stays on this device, with all your changes. Get a subscription or an Op Pass, then Start sharing.',
      };
    case 'mission_limit':
      // Set aside by the server (shared by a host already keeping as many missions as it allows): the connector made it
      // personal again, every change kept.
      return {
        what: `"${names.mission}" wasn't shared: max shared missions reached.`,
        fix: 'Delete an old mission, then try sharing again.',
      };
    case 'not_covered':
      // Set aside by the server: the owner's edit to their own mission with no subscription (nor an Op Pass on it):
      // frozen on the server, so sync puts the original back. The connector copied the mission first: the changes are
      // in "<name> (copy)", on this device only. A subscription would always cover it, so it is the one named.
      return {
        what: `${names.mission} wasn't saved to the cloud: you're not subscribed.`,
        fix: `Your changes are in ${names.mission} (copy), on this device only. See plans to sync again.`,
      };
    case 'linked_row_deleted':
      return { what: `"${item}" wasn't added to the overlay: the overlay or item was deleted.`, fix: 'Add it to another overlay.' };
  }
  return { what: p.detail ?? `${lead} couldn't sync.`, fix: UNKNOWN_FIX };
}
