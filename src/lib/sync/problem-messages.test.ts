import { problemMessage } from './problem-messages';
import type { SyncProblem } from './problems';

const p = (changes: Partial<SyncProblem>): SyncProblem => ({
  rowId: 'i1',
  table: 'map_items',
  missionId: 'm1',
  code: 'too_long',
  field: 'name',
  detail: null,
  createdAt: 1,
  ...changes,
});
const names = { mission: 'Alpha', item: 'P-1', noun: 'point', max: 256 };
const lead = 'The point "P-1" in "Alpha"';

describe('problemMessage', () => {
  it.each([
    ['name', `${lead} has a name over 256 characters.`, 'Shorten its name to sync it.'],
    ['notes', `${lead} has notes over 256 characters.`, 'Shorten its notes to sync it.'],
    ['geometry', `${lead} has too many points to sync.`, 'Simplify its shape, or split it into smaller ones.'],
    ['style', `${lead} has a style too large to sync.`, 'Reset its style to sync it.'],
  ])('too_long %s', (field, what, fix) => {
    expect(problemMessage(p({ field }), names)).toEqual({ what, fix });
  });

  it.each([
    ['name', `${lead} has a name that's too long.`, 'Shorten its name to sync it.'],
    ['notes', `${lead} has notes that are too long.`, 'Shorten its notes to sync it.'],
  ])('too_long %s with no known limit', (field, what, fix) => {
    const { max: _max, ...noMax } = names;
    expect(problemMessage(p({ field }), noMax)).toEqual({ what, fix });
  });

  it('invalid_json with no field', () => {
    expect(problemMessage(p({ code: 'invalid_json', field: null }), names)).toEqual({ what: `${lead} has damaged data.`, fix: 'Delete it and draw it again.' });
  });

  it('operation_too_large says how to make it fit, not that the server kept it', () => {
    expect(problemMessage(p({ code: 'operation_too_large', field: null, detail: 'too big' }), names)).toEqual({
      what: `${lead} is too large to sync.`,
      fix: 'Make it smaller (fewer points or shorter notes), or split it.',
    });
  });

  it('invalid_json names the field', () => {
    expect(problemMessage(p({ code: 'invalid_json', field: 'geometry' }), names)).toEqual({
      what: `${lead} has damaged geometry data.`,
      fix: 'Delete it and draw it again.',
    });
  });

  it('leads with the mission when the problem is on the mission', () => {
    expect(problemMessage(p({ field: 'name' }), { mission: 'Alpha', item: null, noun: 'mission', max: 256 }).what).toBe(
      'The mission "Alpha" has a name over 256 characters.',
    );
  });

  it('row_deleted', () => {
    expect(problemMessage(p({ code: 'row_deleted', field: null }), names)).toEqual({
      what: 'Your change to "P-1" wasn\'t saved: someone deleted it.',
      fix: 'Add it again if you still need it.',
    });
  });

  it('mission_deleted', () => {
    expect(problemMessage(p({ code: 'mission_deleted', field: null }), names)).toEqual({
      what: 'Your change wasn\'t saved: "Alpha" was deleted.',
      fix: 'Your copy is kept on this device.',
    });
  });

  it('linked_row_deleted', () => {
    expect(problemMessage(p({ code: 'linked_row_deleted', field: null }), names)).toEqual({
      what: '"P-1" wasn\'t added to the overlay: the overlay or item was deleted.',
      fix: 'Add it to another overlay.',
    });
  });

  it('edited_while_lapsed says the changes are in the copy, named after the mission', () => {
    const m = problemMessage(p({ code: 'edited_while_lapsed', field: null, detail: 'Edited while lapsed.' }), { mission: 'Op Northfield', item: 'P-1', noun: 'point' });
    expect(`${m.what} ${m.fix}`).toBe(
      "Changed while your subscription had ended. Your changes are in Op Northfield (copy); shared missions can't be changed without a subscription.",
    );
  });

  it("mission_not_running says the changes are in a copy on this device, and why", () => {
    const m = problemMessage(p({ code: 'mission_not_running', field: null, detail: null }), { mission: 'Op Northfield', item: 'P-1', noun: 'point' });
    expect(`${m.what} ${m.fix}`).toBe(
      "Changed while the mission wasn't running. Your changes are in Op Northfield (copy), on this device only. A mission can't be changed while its host has it stopped.",
    );
  });

  it('no_entitlement says the mission was not shared, that it stays on this device, and what to do', () => {
    const m = problemMessage(p({ code: 'no_entitlement', field: null, detail: null }), { mission: 'Op Northfield', item: 'P-1', noun: 'point' });
    expect(`${m.what} ${m.fix}`).toBe(
      '"Op Northfield" wasn\'t shared: sharing needs a subscription or an Op Pass. It stays on this device, with all your changes. Get a subscription or an Op Pass, then Start sharing.',
    );
  });

  it('mission_limit says the mission was not shared and to delete one first', () => {
    const m = problemMessage(p({ code: 'mission_limit', field: null, detail: null }), { mission: 'Op Northfield', item: 'P-1', noun: 'point' });
    expect(`${m.what} ${m.fix}`).toBe(
      '"Op Northfield" wasn\'t shared: max shared missions reached. Delete an old mission, then try sharing again.',
    );
  });

  it('not_covered says nothing pays for the mission, that the changes are in its copy on this device, and to see plans', () => {
    const m = problemMessage(p({ code: 'not_covered', field: null, detail: null }), { mission: 'Op Northfield', item: 'P-1', noun: 'point' });
    expect(`${m.what} ${m.fix}`).toBe(
      'Not saved to the cloud: nothing pays for Op Northfield now. Your changes are in Op Northfield (copy), on this device only. See plans to sync again.',
    );
    expect(`${m.what} ${m.fix}`).not.toMatch(/subscription/i);
  });

  it('shows the server detail for any other code', () => {
    expect(problemMessage(p({ code: 'weird', field: null, detail: 'Nope.' }), names)).toEqual({
      what: 'Nope.',
      fix: 'Your change is kept on the server. Try the change again, or contact support if it keeps happening.',
    });
  });

  it.each([
    ['missions', 'name', { mission: 'Alpha', item: null, noun: 'mission' }, 'The mission "Alpha" has no name.', 'Name it to sync it.'],
    ['overlays', 'name', { mission: 'Alpha', item: 'Overlay', noun: 'overlay' }, 'The overlay "Overlay" in "Alpha" has no name.', 'Name it to sync it.'],
    ['map_items', 'kind', names, `${lead} has damaged kind data.`, 'Delete it and draw it again.'],
    ['overlays', 'sort_order', { mission: 'Alpha', item: 'Fires', noun: 'overlay' }, 'The overlay "Fires" in "Alpha" has a damaged place in the overlay list.', 'Delete it and make it again.'],
  ])('missing %s %s', (table, field, n, what, fix) => {
    expect(problemMessage(p({ table, code: 'missing', field }), n)).toEqual({ what, fix });
  });

  it('out_of_range order', () => {
    expect(problemMessage(p({ table: 'overlays', code: 'out_of_range', field: 'sort_order' }), { mission: 'Alpha', item: 'Fires', noun: 'overlay' })).toEqual({
      what: 'The overlay "Fires" in "Alpha" has a damaged place in the overlay list.',
      fix: 'Delete it and make it again.',
    });
  });

  it.each([
    ['map_items', 'created_at', names, `${lead} has a damaged date.`, 'Delete it and draw it again.'],
    ['overlays', 'updated_at', { mission: 'Alpha', item: 'Fires', noun: 'overlay' }, 'The overlay "Fires" in "Alpha" has a damaged date.', 'Delete it and make it again.'],
    ['map_item_overlays', 'created_at', names, `${lead} has a damaged date.`, 'Take it out of the overlay and add it again.'],
    ['missions', 'updated_at', { mission: 'Alpha', item: null, noun: 'mission' }, 'The mission "Alpha" has a damaged date.', 'Rename it to sync it.'],
    ['missions', 'created_at', { mission: 'Alpha', item: null, noun: 'mission' }, 'The mission "Alpha" has a damaged date.', 'Contact support to repair it.'],
  ])('invalid_time on %s %s', (table, field, n, what, fix) => {
    expect(problemMessage(p({ table, code: 'invalid_time', field }), n)).toEqual({ what, fix });
  });

  it('restore_refused says it is saved on this device and to tap Try again', () => {
    expect(problemMessage(p({ code: 'restore_refused', field: null, detail: 'Nope.' }), names)).toEqual({
      what: `${lead} didn't sync. It's saved on this device.`,
      fix: "Tap Try again. If it still doesn't sync, we've been told and an update will fix it.",
    });
  });
});

