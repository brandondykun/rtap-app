/**
 * @jest-environment node
 */
import { problemNames } from '@/features/sync/problem-toast';
import type { AppDb } from '@/lib/db/app-db';
import { createSqlTestDb, sqlTestPowerSync } from '@/lib/db/sql-test-db';
import { createConnector } from '@/lib/sync/connector';
import { problemMessage } from '@/lib/sync/problem-messages';
import type { SyncProblem } from '@/lib/sync/problems';
import { emptyUploadQueue } from '@/lib/sync/test-fixtures';

import { copyId, lapseGeneration } from './copy-mission';
import { keepLapsedEditsIn } from './lapsed-edits';

const M = '01111111-1111-4111-8111-111111111111';
const ITEM = '11111111-1111-4111-8111-111111111111';
const ME = 'MEME-2345';
const OWNER = 'RAVN-2345';
const NOW = 1_800_000_000_000;
/** When the subscription ended, as /me last said. */
const ENDED = '2026-11-20T12:00:00Z';

const json = (status: number, body: unknown) => new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });

/** Writes a row as the sync service does: straight into the synced table's storage. */
const server = (db: AppDb, table: string, id: string, data: Record<string, unknown>) =>
  db.execute(`INSERT OR REPLACE INTO ps_data__synced_${table} (id, data) VALUES (?, ?)`, [id, JSON.stringify(data)]);

/** Op Northfield, shared by RAVEN, with one point, on a synced file with nothing queued; this phone is a member. */
async function sharedFile(): Promise<AppDb> {
  const db = createSqlTestDb({ synced: true });
  await server(db, 'missions', M, { name: 'Op Northfield', created_at: 1, updated_at: 1, created_by: OWNER, owner_public_id: OWNER, members_can_invite: 0 });
  await server(db, 'map_items', ITEM, { mission_id: M, kind: 'point', geometry: '{"type":"Point","coordinates":[0,0]}', name: 'HOS-1', created_at: 1, updated_at: 1 });
  for (const publicId of [OWNER, ME]) {
    await server(db, 'mission_members', `r-${publicId}`, {
      mission_id: M,
      public_id: publicId,
      callsign: publicId,
      is_owner: publicId === OWNER ? 1 : 0,
      state: 'active',
      departure_reason: '',
      joined_at: '2026-11-01T00:00:00Z',
    });
  }
  await emptyUploadQueue(db);
  return db;
}

describe('edited_while_lapsed in the connector', () => {
  const onProblems = jest.fn();
  const connector = () =>
    createConnector({
      ownsFile: () => true,
      onUnavailable: jest.fn(),
      onProblems,
      onLimits: jest.fn(),
      onEditedWhileLapsed: async (tx, missionId) => {
        await keepLapsedEditsIn(tx, missionId, ME, ENDED, NOW);
      },
    });

  beforeEach(() => onProblems.mockClear());

  it('copies the mission with the edits into "<name> (copy)", records the problem, then completes', async () => {
    const db = await sharedFile();
    // Edited offline with a stale /me: the server sets it aside.
    await db.execute('UPDATE map_items SET name = ?, updated_at = ? WHERE id = ?', ['HOS-1 moved', 5, ITEM]);
    let uploads = 0;
    globalThis.fetch = jest.fn(async () => {
      uploads += 1;
      return json(200, { set_aside: [{ index: 0, reason: 'edited_while_lapsed' }] });
    }) as unknown as typeof fetch;

    await connector().uploadData(sqlTestPowerSync(db));

    expect(uploads).toBe(1);
    const copy = await copyId('lapsed', ME, M, lapseGeneration(ENDED));
    expect(await db.getOptional('SELECT name, created_by FROM missions WHERE id = ?', [copy])).toEqual({ name: 'Op Northfield (copy)', created_by: ME });
    const names = await db.getAll<{ name: string }>('SELECT name FROM map_items WHERE mission_id = ?', [copy]);
    expect(names.map((r) => r.name)).toEqual(['HOS-1 moved']);
    // The original's change is done with, and the copy is personal: on this phone only, nothing queued.
    expect(await db.getAll('SELECT data FROM ps_crud')).toEqual([]);
    expect(await db.getAll('SELECT id FROM local_missions WHERE id = ?', [copy])).toEqual([{ id: copy }]);

    const [problem] = onProblems.mock.calls[0][0] as SyncProblem[];
    expect(problem).toMatchObject({ rowId: ITEM, missionId: M, code: 'edited_while_lapsed' });
    const m = problemMessage(problem, await problemNames(db, problem, null));
    expect(`${m.what} ${m.fix}`).toBe(
      "Changed while your subscription had ended. Your changes are in Op Northfield (copy); shared missions can't be changed without a subscription.",
    );
  });

  it('a mission no longer on the device is skipped, and the upload still completes', async () => {
    const db = createSqlTestDb({ synced: true });
    await db.writeTransaction(async (tx) => {
      expect(await keepLapsedEditsIn(tx, M, ME, ENDED, NOW)).toBeNull();
    });
  });

  it('a copy deleted after one lapse never blocks a later one: the next lapse makes a fresh copy', async () => {
    const db = await sharedFile();
    await db.execute('UPDATE map_items SET name = ?, updated_at = ? WHERE id = ?', ['HOS-1 moved', 5, ITEM]);
    const first = await db.writeTransaction((tx) => keepLapsedEditsIn(tx, M, ME, ENDED, NOW));
    // The user deletes "<name> (copy)": the server keeps tombstones of its ids.
    await db.execute('DELETE FROM map_items WHERE mission_id = ?', [first]);
    await db.execute('DELETE FROM missions WHERE id = ?', [first]);
    await emptyUploadQueue(db);

    // Subscribed again, then lapsed again: /me's end moved on.
    await db.execute('UPDATE map_items SET name = ?, updated_at = ? WHERE id = ?', ['HOS-1 moved again', 9, ITEM]);
    const second = await db.writeTransaction((tx) => keepLapsedEditsIn(tx, M, ME, '2026-12-24T08:00:00Z', NOW + 1));

    expect(second).not.toBe(first);
    expect(second).toBe(await copyId('lapsed', ME, M, lapseGeneration('2026-12-24T08:00:00Z')));
    expect(await db.getOptional('SELECT name FROM missions WHERE id = ?', [second])).toEqual({ name: 'Op Northfield (copy)' });
    const names = await db.getAll<{ id: string; name: string }>('SELECT id, name FROM map_items WHERE mission_id = ?', [second!]);
    expect(names.map((r) => r.name)).toEqual(['HOS-1 moved again']);
    expect(names[0].id).not.toBe(await copyId('lapsed', ME, ITEM, lapseGeneration(ENDED)));
  });

  it('never subscribed (no end on /me): one fixed lapse', async () => {
    const db = await sharedFile();
    const copy = await db.writeTransaction((tx) => keepLapsedEditsIn(tx, M, ME, null, NOW));
    expect(copy).toBe(await copyId('lapsed', ME, M, 'none'));
  });
});

describe('not_covered in the connector: the owner of a frozen mission', () => {
  const onProblems = jest.fn();
  /** As the sync controller wires it: not_covered goes to the lapsed copy, like edited_while_lapsed. */
  const connector = () =>
    createConnector({
      ownsFile: () => true,
      onUnavailable: jest.fn(),
      onProblems,
      onLimits: jest.fn(),
      onEditedWhileLapsed: async (tx, missionId, reason) => {
        expect(reason).toBe('not_covered');
        await keepLapsedEditsIn(tx, missionId, ME, ENDED, NOW);
      },
    });

  /** Op Northfield, this account's own (its only member), with one point. */
  async function ownFile(): Promise<AppDb> {
    const db = createSqlTestDb({ synced: true });
    await server(db, 'missions', M, { name: 'Op Northfield', created_at: 1, updated_at: 1, created_by: ME, owner_public_id: ME, members_can_invite: 0, sync_only: 1 });
    await server(db, 'map_items', ITEM, { mission_id: M, kind: 'point', geometry: '{"type":"Point","coordinates":[0,0]}', name: 'HOS-1', created_at: 1, updated_at: 1 });
    await server(db, 'mission_members', `r-${ME}`, { mission_id: M, public_id: ME, callsign: ME, is_owner: 1, state: 'active', departure_reason: '', joined_at: '2026-11-01T00:00:00Z' });
    await emptyUploadQueue(db);
    return db;
  }

  beforeEach(() => onProblems.mockClear());

  it('keeps the edit in "<name> (copy)", which survives the sync that puts the original back', async () => {
    const db = await ownFile();
    await db.execute('UPDATE map_items SET name = ?, updated_at = ? WHERE id = ?', ['HOS-1 moved', 5, ITEM]);
    globalThis.fetch = jest.fn(async () => json(200, { set_aside: [{ index: 0, reason: 'not_covered' }] })) as unknown as typeof fetch;

    await connector().uploadData(sqlTestPowerSync(db));

    const copy = await copyId('lapsed', ME, M, lapseGeneration(ENDED));
    expect(await db.getOptional('SELECT name FROM missions WHERE id = ?', [copy])).toEqual({ name: 'Op Northfield (copy)' });
    expect(await db.getAll('SELECT id FROM local_missions WHERE id = ?', [copy])).toEqual([{ id: copy }]);
    expect(await db.getAll('SELECT data FROM ps_crud')).toEqual([]);

    // The next checkpoint: the server still has the original as it was, and sync writes it back.
    await server(db, 'map_items', ITEM, { mission_id: M, kind: 'point', geometry: '{"type":"Point","coordinates":[0,0]}', name: 'HOS-1', created_at: 1, updated_at: 1 });
    expect(await db.getOptional('SELECT name FROM map_items WHERE id = ?', [ITEM])).toEqual({ name: 'HOS-1' });
    const names = await db.getAll<{ name: string }>('SELECT name FROM map_items WHERE mission_id = ?', [copy]);
    expect(names.map((r) => r.name)).toEqual(['HOS-1 moved']);

    const [problem] = onProblems.mock.calls[0][0] as SyncProblem[];
    expect(problem).toMatchObject({ rowId: ITEM, missionId: M, code: 'not_covered' });
    const m = problemMessage(problem, await problemNames(db, problem, null));
    expect(`${m.what} ${m.fix}`).toBe(
      'Not saved to the cloud: nothing pays for Op Northfield now. Your changes are in Op Northfield (copy), on this device only. See plans to sync again.',
    );
  });
});
