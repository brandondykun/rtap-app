/**
 * @jest-environment node
 */
import type { components } from '@/lib/api/schema';
import type { AppDb, AppDbTx } from '@/lib/db/app-db';
import { deleteRows, insertRows } from '@/lib/db/insert-rows';
import { createSqlTestDb, sqlTestPowerSync } from '@/lib/db/sql-test-db';

import { createConnector, type MissionDeparting } from './connector';
import { clearConfirmedOriginals, restoreOriginals, retryRestore, shareMission, unshareMission } from './first-copy';
import { dismissProblem, pruneProblems, recordProblems } from './problems';
import { emptyUploadQueue, seedFixtures, switchToSynced, shareAllMissions } from './test-fixtures';

const mockReportSuspect = jest.fn();
jest.mock('@/lib/monitoring/sentry', () => ({ reportSuspect: (...args: unknown[]) => mockReportSuspect(...args) }));
jest.mock('./app-version', () => ({ appVersionKey: () => '1.0.0+test' }));

type SyncToken = components['schemas']['SyncToken'];
type Operation = { op: string; type: string; id: string; data?: Record<string, unknown> };

const LIMITS: SyncToken['limits'] = { max_upload_bytes: 1_000_000, max_upload_operations: 1000, fields: { missions: { name: 256 } } };
const TOKEN: SyncToken = { token: 'pass', expires_at: '2026-11-24T12:05:00Z', endpoint: 'https://sync.test', limits: LIMITS };

const DEPARTURE_TOKEN = '9b3f0c1e-0a51-4d7e-8f2a-5c6d7e8f9a0b';
const json = (status: number, body: unknown) => new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });
const refusal = (status: number, code: string, detail = 'Refused.', data?: unknown) => json(status, { code, detail, ...(data ? { data } : {}) });

/** Answers each request; records every upload's operations. */
let answer: (path: string, operations: Operation[]) => Response | Promise<Response>;
let uploads: Operation[][];
const fetchMock = jest.fn(async (input: RequestInfo | URL) => {
  const req = input as Request;
  const path = new URL(req.url).pathname;
  let operations: Operation[] = [];
  if (path === '/api/v1/sync/upload/') {
    operations = ((await req.json()) as { operations: Operation[] }).operations;
    uploads.push(operations);
  }
  return answer(path, operations);
});

const hooks = () => ({ ownsFile: jest.fn(() => true), onUnavailable: jest.fn(), onProblems: jest.fn(), onLimits: jest.fn() });

const MISSION = '01111111-1111-4111-8111-111111111111';
const ITEM = '11111111-1111-4111-8111-111111111111';
const item = (id: string, name: string) => ({
  id,
  mission_id: MISSION,
  kind: 'point',
  geometry: '{"type":"Point","coordinates":[0,0]}',
  name,
  created_at: 1,
  updated_at: 1,
});

/** A synced file with one shared mission, everything uploaded. */
async function syncedFile(): Promise<AppDb> {
  const db = createSqlTestDb({ synced: true });
  await insertRows(db, 'synced_missions', [{ id: MISSION, name: 'Mission 1', created_at: 1, updated_at: 1 }]);
  await emptyUploadQueue(db);
  return db;
}

/** A file that switched to synced with its fixtures copied: each mission's copy is one queued transaction. */
async function copiedFile(): Promise<AppDb> {
  const db = createSqlTestDb();
  await seedFixtures(db);
  await switchToSynced(db);
  await shareAllMissions(db);
  return db;
}

const queue = (db: AppDb) => db.getAll<{ id: number; tx_id: number; data: string }>('SELECT id, tx_id, data FROM ps_crud ORDER BY id');
const upload = (db: AppDb, connector = createConnector(hooks())) => connector.uploadData(sqlTestPowerSync(db));
const problems = (db: AppDb) => db.getAll<Record<string, unknown>>('SELECT * FROM sync_problems ORDER BY id');
const restored = (db: AppDb) => db.getAll<{ id: string; restored_from: string }>('SELECT id, restored_from FROM sync_restored_rows ORDER BY restored_from');

beforeEach(() => {
  uploads = [];
  fetchMock.mockClear();
  globalThis.fetch = fetchMock as unknown as typeof fetch;
});

describe('fetchCredentials', () => {
  it('asks for a fresh pass each time and passes on its limits', async () => {
    answer = () => json(200, TOKEN);
    const h = hooks();
    const connector = createConnector(h);

    expect(await connector.fetchCredentials()).toEqual({ endpoint: 'https://sync.test', token: 'pass', expiresAt: new Date('2026-11-24T12:05:00Z') });
    await connector.fetchCredentials();

    expect(fetchMock).toHaveBeenCalledTimes(2);
    const req = fetchMock.mock.calls[0][0] as Request;
    expect([req.method, new URL(req.url).pathname]).toEqual(['POST', '/api/v1/sync/token/']);
    expect(h.onLimits).toHaveBeenCalledWith(LIMITS);
  });

  it('returns null and says sync is unavailable once on 503 sync_unavailable, with no problems', async () => {
    answer = () => refusal(503, 'sync_unavailable');
    const h = hooks();
    expect(await createConnector(h).fetchCredentials()).toBeNull();
    expect(h.onUnavailable).toHaveBeenCalledTimes(1);
    expect(h.onProblems).not.toHaveBeenCalled();
  });

  it('returns null when signed out (401)', async () => {
    answer = () => refusal(401, 'not_authenticated');
    expect(await createConnector(hooks()).fetchCredentials()).toBeNull();
  });

  it('throws when offline or the server fails, so the SDK retries', async () => {
    answer = () => refusal(500, 'server_error');
    await expect(createConnector(hooks()).fetchCredentials()).rejects.toThrow();
    answer = () => Promise.reject(new TypeError('Network request failed'));
    await expect(createConnector(hooks()).fetchCredentials()).rejects.toThrow();
  });
});

describe('uploadData', () => {
  it('does nothing with nothing queued', async () => {
    const db = await syncedFile();
    await upload(db);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('sends a transaction under the device table names and completes it on 200', async () => {
    const db = await syncedFile();
    await db.writeTransaction(async (tx) => {
      await insertRows(tx, 'map_items', [item(ITEM, 'A')]);
      await tx.execute('UPDATE missions SET name = ? WHERE id = ?', ['Renamed', MISSION]);
    });
    answer = () => json(200, { set_aside: [] });
    const h = hooks();

    await upload(db, createConnector(h));

    expect(uploads).toHaveLength(1);
    expect(uploads[0]).toEqual([
      { op: 'PUT', type: 'map_items', id: ITEM, data: expect.objectContaining({ name: 'A', mission_id: MISSION }) },
      { op: 'PATCH', type: 'missions', id: MISSION, data: { name: 'Renamed' } },
    ]);
    expect(await queue(db)).toEqual([]);
    expect(h.onProblems).not.toHaveBeenCalled();
  });

  it('never uploads the members table or the server-owned mission columns', async () => {
    const db = await syncedFile();
    const OTHER = '02222222-2222-4222-8222-222222222222';
    await db.writeTransaction(async (tx) => {
      // Nothing in the app writes these; if anything ever does, it stays on the phone.
      await tx.execute(
        `INSERT INTO mission_members (id, mission_id, public_id, callsign, is_owner, state, departure_reason, joined_at)
         VALUES ('m1', ?, 'ABCD-EFGH', 'RAVEN', 1, 'active', '', '2026-11-25T00:00:00Z')`,
        [MISSION],
      );
      await insertRows(tx, 'synced_missions', [{ id: OTHER, name: 'Other', created_at: 2, updated_at: 2, members_can_invite: 1, owner_public_id: 'ABCD-EFGH' }]);
      await tx.execute('UPDATE missions SET name = ?, members_can_invite = 1, owner_public_id = ? WHERE id = ?', ['Renamed', 'WXYZ-2345', MISSION]);
      await tx.execute('UPDATE missions SET members_can_invite = 0 WHERE id = ?', [OTHER]);
    });
    answer = () => json(200, { set_aside: [] });

    await upload(db);

    expect(uploads).toHaveLength(1);
    const sent = uploads[0];
    expect(sent.map((o) => [o.op, o.type, o.id])).toEqual([
      ['PUT', 'missions', OTHER],
      ['PATCH', 'missions', MISSION],
    ]);
    expect(sent[0].data).toEqual(expect.objectContaining({ name: 'Other' }));
    expect(sent[0].data).not.toHaveProperty('members_can_invite');
    expect(sent[0].data).not.toHaveProperty('owner_public_id');
    expect(sent[1].data).toEqual({ name: 'Renamed' });
    expect(await queue(db)).toEqual([]);
  });

  it('completes a transaction of nothing but members rows without a request', async () => {
    const db = await syncedFile();
    await db.execute(
      `INSERT INTO mission_members (id, mission_id, public_id, callsign, is_owner, state, departure_reason, joined_at)
       VALUES ('m1', ?, 'ABCD-EFGH', 'RAVEN', 1, 'active', '', '2026-11-25T00:00:00Z')`,
      [MISSION],
    );
    expect(await queue(db)).toHaveLength(1);

    await upload(db);

    expect(fetchMock).not.toHaveBeenCalled();
    expect(await queue(db)).toEqual([]);
  });

  it("sends a DELETE's edit time from its metadata as data.updated_at, and no data without usable metadata", async () => {
    const db = await syncedFile();
    const ids = ['21111111-1111-4111-8111-111111111111', '31111111-1111-4111-8111-111111111111', '41111111-1111-4111-8111-111111111111', '51111111-1111-4111-8111-111111111111'];
    await insertRows(db, 'map_items', ids.map((id) => item(id, id)));
    await emptyUploadQueue(db);
    await db.writeTransaction(async (tx) => {
      await deleteRows(tx, true, 'map_items', 'id = ?', [ids[0]], 5_000);
      await tx.execute('DELETE FROM map_items WHERE id = ?', [ids[1]]);
      await tx.execute(`UPDATE map_items SET _deleted = TRUE, _metadata = 'not json' WHERE id = ?`, [ids[2]]);
      await tx.execute(`UPDATE map_items SET _deleted = TRUE, _metadata = '{"updated_at":1.5}' WHERE id = ?`, [ids[3]]);
    });
    answer = () => json(200, { set_aside: [] });

    await upload(db);

    expect(uploads[0]).toEqual([
      { op: 'DELETE', type: 'map_items', id: ids[0], data: { updated_at: 5_000 } },
      { op: 'DELETE', type: 'map_items', id: ids[1] },
      { op: 'DELETE', type: 'map_items', id: ids[2] },
      { op: 'DELETE', type: 'map_items', id: ids[3] },
    ]);
    expect(await queue(db)).toEqual([]);
  });

  it('clears the problem of a row once it uploads', async () => {
    const db = await syncedFile();
    await recordProblems(db, [{ rowId: MISSION, table: 'missions', missionId: MISSION, code: 'too_long', field: 'name', detail: null, createdAt: 1 }]);
    await db.execute('UPDATE missions SET name = ? WHERE id = ?', ['Short', MISSION]);
    answer = () => json(200, { set_aside: [] });

    await upload(db);

    expect(await problems(db)).toEqual([]);
  });

  it('records each set-aside operation as a problem and completes the transaction', async () => {
    const db = await syncedFile();
    await insertRows(db, 'map_items', [item(ITEM, 'A')]);
    await emptyUploadQueue(db);
    await db.writeTransaction(async (tx) => {
      await tx.execute('UPDATE missions SET name = ? WHERE id = ?', ['Renamed', MISSION]);
      await tx.execute('UPDATE map_items SET name = ? WHERE id = ?', ['B', ITEM]);
    });
    answer = () => json(200, { set_aside: [{ index: 1, reason: 'row_deleted' }] });
    const h = hooks();

    await upload(db, createConnector(h));

    const expected = { rowId: ITEM, table: 'map_items', missionId: MISSION, code: 'row_deleted', field: null, detail: null };
    expect(h.onProblems).toHaveBeenCalledWith([expect.objectContaining(expected)]);
    expect(await problems(db)).toEqual([expect.objectContaining({ id: ITEM, table_name: 'map_items', mission_id: MISSION, code: 'row_deleted' })]);
    expect(await queue(db)).toEqual([]);
    expect(await restored(db)).toEqual([]);
  });

  it('restores a set-aside PUT that still has its original', async () => {
    const db = await copiedFile();
    const tx = await sqlTestPowerSync(db).getNextCrudTransaction();
    const index = tx!.crud.findIndex((e) => e.table === 'synced_map_items');
    const id = tx!.crud[index].id;
    answer = () => json(200, { set_aside: [{ index, reason: 'mission_deleted' }] });

    await upload(db);

    expect((await restored(db)).map((r) => r.restored_from)).toEqual([id]);
  });

  it('splits a transaction too large for one upload into halves (413), then completes it', async () => {
    const db = await syncedFile();
    await db.writeTransaction((tx) => insertRows(tx, 'map_items', ['1', '2', '3', '4'].map((n) => item(`${n}1111111-1111-4111-8111-111111111111`, n))));
    answer = (_path, operations) => (operations.length > 2 ? refusal(413, 'batch_too_large') : json(200, { set_aside: [] }));

    await upload(db);

    expect(uploads.map((ops) => ops.length)).toEqual([4, 2, 2]);
    expect(uploads[1].concat(uploads[2])).toEqual(uploads[0]);
    expect(await queue(db)).toEqual([]);
  });

  it('numbers set-aside operations of a split upload across the whole transaction', async () => {
    const db = await syncedFile();
    const ids = ['1', '2', '3', '4'].map((n) => `${n}1111111-1111-4111-8111-111111111111`);
    await db.writeTransaction((tx) => insertRows(tx, 'map_items', ids.map((id) => item(id, 'x'))));
    answer = (_path, operations) =>
      operations.length > 2 ? refusal(413, 'batch_too_large') : json(200, { set_aside: operations[0].id === ids[2] ? [{ index: 1, reason: 'mission_deleted' }] : [] });

    await upload(db);

    expect((await problems(db)).map((p) => p.id)).toEqual([ids[3]]);
  });

  it('refuses a single operation too large to split (413) as a problem, so it never blocks the queue', async () => {
    const db = await syncedFile();
    await insertRows(db, 'map_items', [item(ITEM, 'A')]);
    answer = () => refusal(413, 'batch_too_large');
    const h = hooks();

    await upload(db, createConnector(h));

    expect(await queue(db)).toEqual([]);
    expect(await problems(db)).toEqual([expect.objectContaining({ id: ITEM, table_name: 'map_items', mission_id: MISSION, code: 'operation_too_large' })]);
    expect(h.onProblems).toHaveBeenCalledWith([expect.objectContaining({ rowId: ITEM, code: 'operation_too_large' })]);
  });

  it('refuses the one operation of a split half too large to upload, and uploads the rest', async () => {
    const db = await copiedFile();
    const tx = await sqlTestPowerSync(db).getNextCrudTransaction();
    const big = tx!.crud.find((e) => e.table === 'synced_map_items')!;
    answer = (_path, operations) =>
      operations.length > 1 || operations[0].id === big.id ? refusal(413, 'batch_too_large') : json(200, { set_aside: [] });

    await upload(db);

    expect((await problems(db)).map((p) => [p.id, p.code])).toEqual([[big.id, 'operation_too_large']]);
    // A PUT from the file's originals comes back under a new id.
    expect((await restored(db)).map((r) => r.restored_from)).toEqual([big.id]);
    expect(uploads.filter((ops) => ops.length === 1)).toHaveLength(tx!.crud.length);
  });

  it('records a refused (422) operation as a problem, restores the refused copy whole, and completes', async () => {
    const db = await copiedFile();
    const tx = await sqlTestPowerSync(db).getNextCrudTransaction();
    const missionId = tx!.crud[0].id;
    const index = tx!.crud.findIndex((e) => e.table === 'synced_map_items');
    const refusedRow = tx!.crud[index];
    answer = () => refusal(422, 'invalid_operation', 'Operation is malformed.', { index });
    const h = hooks();

    await upload(db, createConnector(h));

    const expected = { rowId: refusedRow.id, table: 'map_items', missionId, code: 'invalid_operation', detail: 'Operation is malformed.' };
    expect(h.onProblems).toHaveBeenCalledWith([expect.objectContaining(expected)]);
    expect(await problems(db)).toEqual([expect.objectContaining({ id: refusedRow.id, code: 'invalid_operation' })]);
    // The mission came back whole, as one restored copy.
    const copies = await db.getAll<{ id: string; name: string }>("SELECT id, name FROM missions WHERE id IN (SELECT id FROM sync_restored_rows WHERE table_name = 'missions')");
    expect(copies).toHaveLength(1);
    // It keeps its name: the restore is invisible to the person.
    expect(copies[0].name).toBe((await db.getOptional<{ name: string }>('SELECT name FROM local_missions WHERE id = ?', [missionId]))!.name);
    expect((await restored(db)).map((r) => r.restored_from)).toContain(missionId);
    // The refused transaction is gone; what's queued now is other missions' copies and the restored rows.
    const queuedIds = (await queue(db)).map((r) => JSON.parse(r.data).id as string);
    expect(queuedIds).not.toContain(missionId);
    expect(queuedIds).toContain(copies[0].id);
  });

  it('a restored copy refused again is not restored again: one problem says it is kept, and the originals stay', async () => {
    const db = await copiedFile();
    const first = await sqlTestPowerSync(db).getNextCrudTransaction();
    const missionId = first!.crud[0].id;
    answer = () => refusal(422, 'invalid_operation', 'Refused.', { index: 1 });
    await upload(db);
    const copy = (await db.getOptional<{ id: string }>("SELECT id FROM sync_restored_rows WHERE table_name = 'missions'"))!.id;
    const restoredBefore = await restored(db);
    // Every other mission's copy uploads; the restored copy is next in the queue.
    answer = () => json(200, { set_aside: [] });
    for (let tx = await sqlTestPowerSync(db).getNextCrudTransaction(); tx && tx.crud[0].id !== copy; tx = await sqlTestPowerSync(db).getNextCrudTransaction())
      await upload(db);
    answer = () => refusal(422, 'invalid_operation', 'Refused again.', { index: 2 });
    const h = hooks();

    await upload(db, createConnector(h));

    // Not restored a second time.
    expect(await restored(db)).toEqual(restoredBefore);
    expect(await db.getAll("SELECT id FROM missions WHERE id IN (SELECT id FROM sync_restored_rows WHERE table_name = 'missions')")).toEqual([{ id: copy }]);
    // One problem, on the restored mission, placed in the original mission.
    const expected = { rowId: copy, table: 'missions', missionId, code: 'restore_refused', detail: 'Refused again.', appVersion: '1.0.0+test', acknowledgedAt: null };
    expect(h.onProblems).toHaveBeenCalledWith([expect.objectContaining(expected)]);
    // Most likely a bug: reported, with nothing the row says.
    expect(mockReportSuspect).toHaveBeenCalledWith('[sync] a restored copy was refused again', { table: 'missions', reason: 'invalid_operation' });
    // The next download takes the refused rows off the phone (as the sync service would, bypassing the upload queue).
    for (const table of ['missions', 'map_items', 'overlays', 'map_item_overlays'])
      await db.execute(`DELETE FROM ps_data__synced_${table} WHERE id IN (SELECT id FROM sync_restored_rows)`);
    // Its row is gone, but its problem stays, and so do the originals, the only copy now.
    await pruneProblems(db);
    expect((await problems(db)).filter((p) => p.code === 'restore_refused').map((p) => p.id)).toEqual([copy]);
    expect(await queue(db)).toEqual([]);
    await clearConfirmedOriginals(db);
    expect(await db.getOptional('SELECT id FROM local_missions WHERE id = ?', [missionId])).not.toBeNull();
    expect(await db.getOptional('SELECT id FROM local_map_items WHERE mission_id = ? LIMIT 1', [missionId])).not.toBeNull();
  });

  it('a restored copy refused, then its later edit set aside: the problem stays restore_refused and the originals stay', async () => {
    const db = await copiedFile();
    await emptyUploadQueue(db);
    const [original] = await db.getAll<{ id: string; mission_id: string }>('SELECT id, mission_id FROM map_items ORDER BY id LIMIT 1');
    // The first copy of the item was refused (taken off), and it was restored as X'.
    await db.execute('DELETE FROM map_items WHERE id = ?', [original.id]);
    await emptyUploadQueue(db);
    await restoreOriginals(db, [original.id]);
    const copy = (await db.getOptional<{ id: string }>('SELECT id FROM sync_restored_rows WHERE restored_from = ?', [original.id]))!.id;
    // The person edits X' before it uploads: a PATCH queued behind its PUT.
    await db.execute('UPDATE map_items SET name = ? WHERE id = ?', ['Edited', copy]);

    answer = () => refusal(422, 'invalid_operation', 'Refused again.', { index: 0 });
    await upload(db);
    // The server never had X': the edit is set aside.
    answer = () => json(200, { set_aside: [{ index: 0, reason: 'row_deleted' }] });
    await upload(db);
    expect(await queue(db)).toEqual([]);

    expect((await problems(db)).map((p) => [p.id, p.code])).toEqual([[copy, 'restore_refused']]);
    // The next download takes X' off the phone.
    await db.execute('DELETE FROM ps_data__synced_map_items WHERE id = ?', [copy]);
    await pruneProblems(db);
    expect(await dismissProblem(db, copy)).toBe(false);
    expect((await problems(db)).map((p) => p.id)).toEqual([copy]);
    await clearConfirmedOriginals(db);
    expect(await db.getOptional('SELECT id FROM local_map_items WHERE id = ?', [original.id])).not.toBeNull();
  });

  /** Two items of one mission refused once and restored alone (as X' and Y'), their restored copies queued as one transaction. */
  async function twoRestoredItems() {
    const db = await copiedFile();
    await emptyUploadQueue(db);
    const originals = await db.getAll<{ id: string; mission_id: string }>(
      'SELECT id, mission_id FROM map_items WHERE mission_id = (SELECT mission_id FROM map_items GROUP BY mission_id HAVING COUNT(*) > 1 ORDER BY mission_id LIMIT 1) ORDER BY id LIMIT 2',
    );
    for (const o of originals) await db.execute('DELETE FROM map_items WHERE id = ?', [o.id]);
    await emptyUploadQueue(db);
    const newIds = await restoreOriginals(db, originals.map((o) => o.id));
    const tx = await sqlTestPowerSync(db).getNextCrudTransaction();
    const copies = tx!.crud.map((e) => e.id);
    expect(copies).toEqual(originals.map((o) => newIds.get(o.id)));
    return { db, originals, copies };
  }

  it('an innocent restored PUT in a refused range is restored again, not marked restore_refused', async () => {
    const { db, originals, copies } = await twoRestoredItems();
    answer = () => refusal(422, 'invalid_operation', 'Refused again.', { index: 0 });
    const h = hooks();

    await upload(db, createConnector(h));

    // Only the named one is refused even restored.
    expect((await problems(db)).map((p) => [p.id, p.code])).toEqual([[copies[0], 'restore_refused']]);
    expect(h.onProblems).toHaveBeenCalledWith([expect.objectContaining({ rowId: copies[0], code: 'restore_refused' })]);
    // The other comes back from its original under a new id, queued to upload, with no problem.
    const again = (await restored(db)).filter((r) => r.restored_from === originals[1].id);
    expect(again).toHaveLength(1);
    expect(again[0].id).not.toBe(copies[1]);
    expect(await db.getOptional('SELECT id FROM map_items WHERE id = ?', [again[0].id])).not.toBeNull();
    expect((await queue(db)).map((r) => JSON.parse(r.data).id as string)).toEqual([again[0].id]);
    // The named one is not restored again.
    expect((await restored(db)).filter((r) => r.restored_from === originals[0].id).map((r) => r.id)).toEqual([copies[0]]);
  });

  it('an innocent restored PUT is restored again only once, even when its transaction is refused again', async () => {
    const { db, originals } = await twoRestoredItems();
    answer = () => refusal(422, 'invalid_operation', 'Refused again.', { index: 0 });
    // As if the app was killed after the restore but before the transaction completed: the same batch comes again.
    const powerSync = sqlTestPowerSync(db);
    const neverCompletes = Object.create(powerSync) as typeof powerSync;
    neverCompletes.getNextCrudTransaction = async () => {
      const tx = await powerSync.getNextCrudTransaction();
      return tx && Object.assign(Object.create(tx) as typeof tx, { complete: async () => {} });
    };
    const connector = createConnector(hooks());

    await connector.uploadData(neverCompletes);
    await connector.uploadData(neverCompletes);

    expect((await restored(db)).filter((r) => r.restored_from === originals[1].id)).toHaveLength(1);
  });

  it('a refusal naming no operation still marks every restored PUT', async () => {
    const { db, copies } = await twoRestoredItems();
    const before = await restored(db);
    answer = () => refusal(422, 'invalid_operation', "The upload isn't valid JSON.");

    await upload(db);

    expect((await problems(db)).map((p) => [p.id, p.code])).toEqual(copies.map((id) => [id, 'restore_refused']).sort());
    expect(await restored(db)).toEqual(before);
    expect(await queue(db)).toEqual([]);
  });

  it('Try again on a refused restore: the problem stays until the new copy uploads; refused again, it still shows', async () => {
    const { db, copies } = await twoRestoredItems();
    answer = () => refusal(422, 'invalid_operation', 'Refused again.', { index: 0 });
    await upload(db);
    answer = () => json(200, { set_aside: [] });
    await upload(db);
    expect((await problems(db)).map((p) => p.code)).toEqual(['restore_refused']);

    // Refused again: still listed, on the new copy.
    expect(await retryRestore(db, copies[0])).toBe(true);
    const again = (await problems(db))[0].id as string;
    expect(again).not.toBe(copies[0]);
    answer = () => refusal(422, 'invalid_operation', 'Refused a third time.', { index: 0 });
    await upload(db);
    expect((await problems(db)).map((p) => [p.id, p.code])).toEqual([[again, 'restore_refused']]);

    // Uploaded: gone.
    expect(await retryRestore(db, again)).toBe(true);
    answer = () => json(200, { set_aside: [] });
    await upload(db);
    expect(await problems(db)).toEqual([]);
    expect(await queue(db)).toEqual([]);
  });

  it('a problem on a restored row whose mission still has originals is never pruned or dismissed, whatever its code', async () => {
    const db = await copiedFile();
    await emptyUploadQueue(db);
    const [original] = await db.getAll<{ id: string; mission_id: string }>('SELECT id, mission_id FROM map_items ORDER BY id LIMIT 1');
    await restoreOriginals(db, [original.id]);
    const copy = (await db.getOptional<{ id: string }>('SELECT id FROM sync_restored_rows WHERE restored_from = ?', [original.id]))!.id;
    await recordProblems(db, [{ rowId: copy, table: 'map_items', missionId: original.mission_id, code: 'row_deleted', field: null, detail: null, createdAt: 1 }]);
    await db.execute('DELETE FROM ps_data__synced_map_items WHERE id = ?', [copy]);

    await pruneProblems(db);
    expect(await dismissProblem(db, copy)).toBe(false);

    expect((await problems(db)).map((p) => p.id)).toEqual([copy]);
  });

  it('a problem on a restored row that already uploaded can be dismissed', async () => {
    const db = await copiedFile();
    // Every mission's copy uploads but the first item's, refused: it's restored under a new id.
    const first = await sqlTestPowerSync(db).getNextCrudTransaction();
    const missionId = first!.crud[0].id;
    const index = first!.crud.findIndex((e) => e.table === 'synced_map_items');
    const original = first!.crud[index].id;
    answer = () => refusal(422, 'invalid_operation', 'Refused.', { index });
    await upload(db);
    const [restoredItem] = await db.getAll<{ id: string }>('SELECT id FROM sync_restored_rows WHERE restored_from = ?', [original]);
    // The restored copy uploads clean, with everything else.
    answer = () => json(200, { set_aside: [] });
    while ((await queue(db)).length > 0) await upload(db);
    // The person dismisses the first refusal: its row is back, restored.
    expect(await dismissProblem(db, original)).toBe(true);
    expect(await problems(db)).toEqual([]);
    // Later, the person edits the restored item, but someone has deleted it: the edit is set aside.
    await db.execute('UPDATE map_items SET name = ? WHERE id = ?', ['Edited', restoredItem.id]);
    answer = () => json(200, { set_aside: [{ index: 0, reason: 'row_deleted' }] });
    await upload(db);
    expect((await problems(db)).map((p) => [p.id, p.code])).toEqual([[restoredItem.id, 'row_deleted']]);
    // The next download takes it off the phone.
    await db.execute('DELETE FROM ps_data__synced_map_items WHERE id = ?', [restoredItem.id]);

    expect(await dismissProblem(db, restoredItem.id)).toBe(true);

    await clearConfirmedOriginals(db);
    expect(await db.getOptional('SELECT id FROM local_missions WHERE id = ?', [missionId])).toBeNull();
    expect(await db.getOptional('SELECT id FROM local_map_items WHERE mission_id = ? LIMIT 1', [missionId])).toBeNull();
  });

  it('restores a refused row only once, even when its transaction is refused again', async () => {
    const db = await copiedFile();
    const tx = await sqlTestPowerSync(db).getNextCrudTransaction();
    const missionId = tx!.crud[0].id;
    // As if the earlier refusal restored it, then the app was killed before the transaction completed.
    await restoreOriginals(db, [missionId]);
    const before = await restored(db);
    answer = () => refusal(422, 'invalid_operation', 'Refused.', { index: 0 });

    await upload(db);

    expect(await restored(db)).toEqual(before);
  });

  it('restores a refused item whose mission is not in the transaction on its own', async () => {
    const db = await copiedFile();
    await emptyUploadQueue(db);
    const [row] = await db.getAll<Record<string, string | number | null> & { id: string }>('SELECT * FROM map_items ORDER BY id LIMIT 1');
    await db.execute('DELETE FROM map_items WHERE id = ?', [row.id]);
    await emptyUploadQueue(db);
    await insertRows(db, 'map_items', [row]);
    answer = () => refusal(422, 'invalid_operation', 'Refused.', { index: 0 });

    await upload(db);

    expect((await restored(db)).map((r) => r.restored_from)).toEqual([row.id]);
    expect(await db.getAll("SELECT id FROM sync_restored_rows WHERE table_name = 'missions'")).toEqual([]);
  });

  it('never restores for a refused PATCH or DELETE', async () => {
    const db = await copiedFile();
    await emptyUploadQueue(db);
    const [row] = await db.getAll<{ id: string; mission_id: string }>('SELECT id, mission_id FROM map_items ORDER BY id LIMIT 1');
    await db.writeTransaction(async (tx) => {
      await tx.execute('UPDATE map_items SET name = ? WHERE id = ?', ['x', row.id]);
      await tx.execute('DELETE FROM map_items WHERE id = ?', [row.id]);
    });
    answer = () => refusal(422, 'forbidden_operation', "You can't make this change.", { index: 1 });
    const h = hooks();

    await upload(db, createConnector(h));

    expect(await restored(db)).toEqual([]);
    expect(h.onProblems).toHaveBeenCalledWith([expect.objectContaining({ rowId: row.id, missionId: row.mission_id, code: 'forbidden_operation' })]);
    expect(await queue(db)).toEqual([]);
  });

  it('marks every operation of a refusal that names none', async () => {
    const db = await syncedFile();
    await db.writeTransaction((tx) => insertRows(tx, 'map_items', [item(ITEM, 'A'), item('21111111-1111-4111-8111-111111111111', 'B')]));
    answer = () => refusal(422, 'invalid_operation', "The upload isn't valid JSON.");

    await upload(db);

    expect((await problems(db)).map((p) => p.id)).toEqual([ITEM, '21111111-1111-4111-8111-111111111111']);
  });

  it('treats a refusal naming an operation it was not sent as naming none', async () => {
    const db = await syncedFile();
    await insertRows(db, 'map_items', [item(ITEM, 'A')]);
    answer = () => refusal(422, 'invalid_operation', 'Refused.', { index: 7 });

    await upload(db);

    expect((await problems(db)).map((p) => p.id)).toEqual([ITEM]);
    expect(await queue(db)).toEqual([]);
  });

  it('keeps a transaction for a departing mission queued, and logs it once', async () => {
    const warn = jest.spyOn(console, 'warn').mockImplementation(() => {});
    const db = await syncedFile();
    await db.execute('UPDATE missions SET name = ? WHERE id = ?', ['Renamed', MISSION]);
    const before = await queue(db);
    answer = () => refusal(422, 'mission_departing', 'You are no longer a member.', { index: 0 });
    const h = hooks();
    const connector = createConnector(h);

    await expect(upload(db, connector)).rejects.toThrow();
    await expect(upload(db, connector)).rejects.toThrow();

    expect(await queue(db)).toEqual(before);
    expect(h.onProblems).not.toHaveBeenCalled();
    expect(warn).toHaveBeenCalledTimes(1);
    warn.mockRestore();
  });

  it('a departing mission: its operations are kept by the hook in the upload write and dropped, the rest sent again', async () => {
    const db = await syncedFile();
    const OTHER = '02222222-2222-4222-8222-222222222222';
    const GONE = '33333333-3333-4333-8333-333333333333';
    await insertRows(db, 'synced_missions', [{ id: OTHER, name: 'Other', created_at: 2, updated_at: 2 }]);
    await insertRows(db, 'map_items', [item(GONE, 'Gone')]);
    await emptyUploadQueue(db);
    await db.writeTransaction(async (tx) => {
      await tx.execute('UPDATE missions SET name = ? WHERE id = ?', ['Other renamed', OTHER]);
      // A DELETE sends no mission: it's placed by its previous mission_id.
      await deleteRows(tx, true, 'map_items', 'id = ?', [GONE], 3);
      await insertRows(tx, 'map_items', [item(ITEM, 'A')]);
    });
    answer = (_, ops) =>
      ops.some((o) => o.id === GONE || o.id === ITEM) ? refusal(422, 'mission_departing', 'No longer a member.', { index: ops.findIndex((o) => o.id === ITEM), reason: 'removed', token: DEPARTURE_TOKEN, keep_copy: true }) : json(200, { set_aside: [] });
    const departing: string[] = [];
    const h = {
      ...hooks(),
      onMissionDeparting: jest.fn(async (tx: AppDbTx, mission: string, how: MissionDeparting) => {
        expect(how).toEqual({ reason: 'removed', token: DEPARTURE_TOKEN, keepCopy: true });
        // Inside the write: what it writes lands with the transaction's completion.
        await tx.execute('UPDATE missions SET name = ? WHERE id = ?', ['Kept', mission]);
        departing.push(mission);
      }),
      onDeparted: jest.fn(),
    };

    await upload(db, createConnector(h));

    expect(uploads.map((ops) => ops.map((o) => o.id))).toEqual([[OTHER, GONE, ITEM], [OTHER]]);
    expect(departing).toEqual([MISSION]);
    expect(h.onDeparted).toHaveBeenCalledTimes(1);
    expect(h.onProblems).not.toHaveBeenCalled();
    expect(await problems(db)).toEqual([]);
    // Only the hook's own write is queued now.
    expect((await queue(db)).map((r) => JSON.parse(r.data).id)).toEqual([MISSION]);
  });

  it('edited_while_lapsed: the hook keeps each mission once, inside the upload write, then the problems are recorded and it completes', async () => {
    const db = await syncedFile();
    const OTHER = '02222222-2222-4222-8222-222222222222';
    const SECOND = '22222222-2222-4222-8222-222222222222';
    await insertRows(db, 'synced_missions', [{ id: OTHER, name: 'Other', created_at: 2, updated_at: 2 }]);
    await insertRows(db, 'map_items', [item(ITEM, 'A'), item(SECOND, 'B')]);
    await emptyUploadQueue(db);
    await db.writeTransaction(async (tx) => {
      await tx.execute('UPDATE missions SET name = ? WHERE id = ?', ['Other renamed', OTHER]);
      await tx.execute('UPDATE map_items SET name = ? WHERE id = ?', ['A2', ITEM]);
      await tx.execute('UPDATE map_items SET name = ? WHERE id = ?', ['B2', SECOND]);
    });
    answer = () =>
      json(200, {
        set_aside: [
          { index: 1, reason: 'edited_while_lapsed' },
          { index: 2, reason: 'edited_while_lapsed' },
        ],
      });
    const kept: string[] = [];
    const h = {
      ...hooks(),
      onEditedWhileLapsed: jest.fn(async (tx: AppDbTx, mission: string) => {
        // Inside the write, before anything is recorded: the edits are still what the phone shows.
        expect(await tx.getAll('SELECT id FROM sync_problems')).toEqual([]);
        expect(await tx.getOptional<{ name: string }>('SELECT name FROM map_items WHERE id = ?', [ITEM])).toEqual({ name: 'A2' });
        await tx.execute('UPDATE missions SET name = ? WHERE id = ?', ['Other kept', OTHER]);
        kept.push(mission);
      }),
    };

    await upload(db, createConnector(h));

    expect(kept).toEqual([MISSION]);
    const lapsed = { table: 'map_items', missionId: MISSION, code: 'edited_while_lapsed', field: null, detail: null };
    expect(h.onProblems).toHaveBeenCalledWith([expect.objectContaining({ ...lapsed, rowId: ITEM }), expect.objectContaining({ ...lapsed, rowId: SECOND })]);
    expect((await problems(db)).map((r) => [r.id, r.code])).toEqual([
      [ITEM, 'edited_while_lapsed'],
      [SECOND, 'edited_while_lapsed'],
    ]);
    // The transaction completed: only the hook's own write is queued.
    expect((await queue(db)).map((r) => JSON.parse(r.data).id)).toEqual([OTHER]);
  });

  it('edited_while_lapsed: brings /me up to date first, outside the upload write, then keeps the edits', async () => {
    const db = await syncedFile();
    await insertRows(db, 'map_items', [item(ITEM, 'A')]);
    await emptyUploadQueue(db);
    await db.execute('UPDATE map_items SET name = ? WHERE id = ?', ['A2', ITEM]);
    answer = () => json(200, { set_aside: [{ index: 0, reason: 'edited_while_lapsed' }] });
    const order: string[] = [];
    const h = {
      ...hooks(),
      beforeEditedWhileLapsed: jest.fn(async () => {
        // Not inside a write: another write goes through meanwhile.
        await db.writeTransaction(async () => {});
        order.push('before');
      }),
      onEditedWhileLapsed: jest.fn(async () => {
        order.push('keep');
      }),
    };

    await upload(db, createConnector(h));

    expect(order).toEqual(['before', 'keep']);
    expect(await queue(db)).toEqual([]);
  });

  it('edited_while_lapsed: /me not brought up to date (offline) still keeps the edits and completes', async () => {
    const db = await syncedFile();
    await insertRows(db, 'map_items', [item(ITEM, 'A')]);
    await emptyUploadQueue(db);
    await db.execute('UPDATE map_items SET name = ? WHERE id = ?', ['A2', ITEM]);
    answer = () => json(200, { set_aside: [{ index: 0, reason: 'edited_while_lapsed' }] });
    const warn = jest.spyOn(console, 'warn').mockImplementation(() => {});
    const h = { ...hooks(), beforeEditedWhileLapsed: jest.fn(async () => Promise.reject(new Error('offline'))), onEditedWhileLapsed: jest.fn(async () => {}) };

    await upload(db, createConnector(h));

    expect(h.onEditedWhileLapsed).toHaveBeenCalledWith(expect.anything(), MISSION, 'edited_while_lapsed');
    expect((await problems(db)).map((r) => r.code)).toEqual(['edited_while_lapsed']);
    expect(await queue(db)).toEqual([]);
    warn.mockRestore();
  });

  it('nothing set aside as edited_while_lapsed: /me is not asked for', async () => {
    const db = await syncedFile();
    await insertRows(db, 'map_items', [item(ITEM, 'A')]);
    await emptyUploadQueue(db);
    await db.execute('UPDATE map_items SET name = ? WHERE id = ?', ['A2', ITEM]);
    answer = () => json(200, { set_aside: [] });
    const h = { ...hooks(), beforeEditedWhileLapsed: jest.fn(async () => {}), onEditedWhileLapsed: jest.fn(async () => {}) };

    await upload(db, createConnector(h));

    expect(h.beforeEditedWhileLapsed).not.toHaveBeenCalled();
  });

  it('edited_while_lapsed without a hook still records the problem and completes', async () => {
    const db = await syncedFile();
    await insertRows(db, 'map_items', [item(ITEM, 'A')]);
    await emptyUploadQueue(db);
    await db.execute('UPDATE map_items SET name = ? WHERE id = ?', ['A2', ITEM]);
    answer = () => json(200, { set_aside: [{ index: 0, reason: 'edited_while_lapsed' }] });

    await upload(db);

    expect((await problems(db)).map((r) => r.code)).toEqual(['edited_while_lapsed']);
    expect(await queue(db)).toEqual([]);
  });

  it('mission_not_running: the hook keeps the edits in a copy, with the reason, then the problem is recorded and it completes', async () => {
    const db = await syncedFile();
    await insertRows(db, 'map_items', [item(ITEM, 'A')]);
    await emptyUploadQueue(db);
    await db.execute('UPDATE map_items SET name = ? WHERE id = ?', ['A2', ITEM]);
    answer = () => json(200, { set_aside: [{ index: 0, reason: 'mission_not_running' }] });
    const h = { ...hooks(), beforeEditedWhileLapsed: jest.fn(async () => {}), onEditedWhileLapsed: jest.fn(async () => {}) };

    await upload(db, createConnector(h));

    expect(h.onEditedWhileLapsed).toHaveBeenCalledWith(expect.anything(), MISSION, 'mission_not_running');
    expect((await problems(db)).map((r) => r.code)).toEqual(['mission_not_running']);
    expect(await queue(db)).toEqual([]);
  });

  describe('no_entitlement: shared with nothing to start it with, so the server never took the mission', () => {
    /** A personal mission with a point, shared (its upload queued). */
    async function sharedPersonal(): Promise<AppDb> {
      const db = createSqlTestDb({ synced: true, allShared: false });
      await db.execute('INSERT INTO missions (id, name, created_at, updated_at) VALUES (?, ?, 1, 1)', [MISSION, 'Op Northfield']);
      await insertRows(db, 'map_items', [item(ITEM, 'HOS-1')]);
      expect(await shareMission(db, MISSION)).toBe(true);
      return db;
    }
    const notShared = () => json(200, { set_aside: [0, 1].map((index) => ({ index, reason: 'no_entitlement' })) });
    const withHook = () => ({ ...hooks(), onNotShared: jest.fn((tx: AppDbTx, id: string) => unshareMission(tx, id).then(() => {})) });

    it('makes it personal again as it is now (a change since sharing kept), with one problem on the mission, nothing restored', async () => {
      const db = await sharedPersonal();
      // Changed after sharing, before the upload went: the change is in the shared copy only.
      await db.execute('UPDATE map_items SET name = ? WHERE id = ?', ['HOS-1 moved', ITEM]);
      answer = (_path, operations) => json(200, { set_aside: operations.map((_, index) => ({ index, reason: 'no_entitlement' })) });
      const h = withHook();

      while ((await queue(db)).length > 0) await upload(db, createConnector(h));

      expect(h.onNotShared).toHaveBeenCalledWith(expect.anything(), MISSION);
      expect(await restored(db)).toEqual([]);
      expect((await problems(db)).map((p) => [p.id, p.code])).toEqual([[MISSION, 'no_entitlement']]);
      // The next download takes the shared copy off the phone (the server has none), as the sync service would.
      for (const table of ['missions', 'map_items']) await db.execute(`DELETE FROM ps_data__synced_${table}`);
      // The same mission, same id and name, personal, with the change.
      expect(await db.getAll('SELECT id, name FROM missions')).toEqual([{ id: MISSION, name: 'Op Northfield' }]);
      expect(await db.getAll('SELECT id FROM local_missions')).toEqual([{ id: MISSION }]);
      expect(await db.getAll('SELECT name FROM map_items')).toEqual([{ name: 'HOS-1 moved' }]);
      expect(await db.getAll('SELECT mission_id FROM sync_copied_missions')).toEqual([]);
      // Shareable again later.
      expect(await shareMission(db, MISSION)).toBe(true);
    });

    it('mission_limit (the host keeps as many missions as the server allows) makes it personal again the same way', async () => {
      const db = await sharedPersonal();
      answer = (_path, operations) => json(200, { set_aside: operations.map((_, index) => ({ index, reason: 'mission_limit' })) });
      const h = withHook();

      while ((await queue(db)).length > 0) await upload(db, createConnector(h));

      expect(h.onNotShared).toHaveBeenCalledWith(expect.anything(), MISSION);
      expect((await problems(db)).map((p) => [p.id, p.code])).toEqual([[MISSION, 'mission_limit']]);
    });

    it('without the hook, only the problems are recorded', async () => {
      const db = await sharedPersonal();
      answer = notShared;

      await upload(db);

      expect((await problems(db)).map((p) => p.code)).toEqual(['no_entitlement', 'no_entitlement']);
    });
  });

  it('keeps the transaction queued on a 403', async () => {
    const db = await syncedFile();
    await db.execute('UPDATE missions SET name = ? WHERE id = ?', ['Renamed', MISSION]);
    const before = await queue(db);
    answer = () => refusal(403, 'not_allowed');

    await expect(upload(db, createConnector(hooks()))).rejects.toThrow();

    expect(await queue(db)).toEqual(before);
  });

  it('neither asks for a pass nor uploads when the signed-in account no longer owns the file', async () => {
    const db = await syncedFile();
    await db.execute('UPDATE missions SET name = ? WHERE id = ?', ['Renamed', MISSION]);
    const before = await queue(db);
    answer = (path) => (path === '/api/v1/sync/token/' ? json(200, TOKEN) : json(200, { set_aside: [] }));
    const h = { ...hooks(), ownsFile: jest.fn(() => false) };
    const connector = createConnector(h);

    expect(await connector.fetchCredentials()).toBeNull();
    await expect(connector.uploadData(sqlTestPowerSync(db))).rejects.toThrow();

    expect(fetchMock).not.toHaveBeenCalled();
    expect(await queue(db)).toEqual(before);
  });

  it('keeps the transaction queued on any other failure', async () => {
    const db = await syncedFile();
    await db.execute('UPDATE missions SET name = ? WHERE id = ?', ['Renamed', MISSION]);
    const before = await queue(db);

    answer = () => refusal(500, 'server_error');
    await expect(upload(db)).rejects.toThrow();
    answer = () => Promise.reject(new TypeError('Network request failed'));
    await expect(upload(db)).rejects.toThrow();

    expect(await queue(db)).toEqual(before);
  });
});

