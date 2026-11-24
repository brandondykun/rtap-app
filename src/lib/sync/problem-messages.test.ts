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
      fix: 'Your copy is kept on this phone.',
    });
  });

  it('linked_row_deleted', () => {
    expect(problemMessage(p({ code: 'linked_row_deleted', field: null }), names)).toEqual({
      what: '"P-1" wasn\'t added to the overlay: the overlay or item was deleted.',
      fix: 'Add it to another overlay.',
    });
  });

  it('shows the server detail for any other code', () => {
    expect(problemMessage(p({ code: 'weird', field: null, detail: 'Nope.' }), names)).toEqual({
      what: 'Nope.',
      fix: 'Your change is kept on the server. Try the change again, or contact support if it keeps happening.',
    });
  });
});
