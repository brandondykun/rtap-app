/**
 * @jest-environment node
 */
import { firstValueFrom } from 'rxjs';

import type { AppDb } from '@/lib/db/app-db';
import { closeSqlTestDbs, createSqlTestDb } from '@/lib/db/sql-test-db';

import { watchCallsignNotes } from './callsign-notices';
import { dismissNotice, observeNotices } from './notices';

const MISSION = '01111111-1111-4111-8111-111111111111';
const ME = 'MEME-2345';
const OTHER = 'OTHR-2345';

async function server(db: AppDb, rows: { id: string; public_id: string; callsign: string; callsign_note: string }[]) {
  await db.execute('INSERT OR REPLACE INTO ps_data__synced_missions (id, data) VALUES (?, ?)', [
    MISSION,
    JSON.stringify({ name: 'Op Northfield', created_at: 1, updated_at: 1, members_can_invite: 0, owner_public_id: OTHER }),
  ]);
  for (const { id, ...rest } of rows) {
    const data = { mission_id: MISSION, departure_reason: '', is_owner: 0, state: 'active', joined_at: '2026-11-22T00:00:00Z', ...rest };
    await db.execute('INSERT OR REPLACE INTO ps_data__synced_mission_members (id, data) VALUES (?, ?)', [id, JSON.stringify(data)]);
  }
}

const shown = (db: AppDb) => firstValueFrom(observeNotices(db));
const settle = () => new Promise((r) => setTimeout(r, 50));
const row = (public_id: string, callsign: string, callsign_note: string) => ({ id: `r-${public_id}`, public_id, callsign, callsign_note });

afterEach(closeSqlTestDbs);

describe('watchCallsignNotes', () => {
  it('a numbered own row adds one notice, and a restart or re-emit adds none', async () => {
    const db = createSqlTestDb({ synced: true });
    await server(db, [row(ME, 'HAWK 2', 'numbered')]);
    const stop = watchCallsignNotes(db, ME, () => 'HAWK');
    await settle();
    expect((await shown(db)).map((n) => n.text)).toEqual([
      "Another member of Op Northfield already goes by HAWK, so you're HAWK 2 there. Change it on its Team screen.",
    ]);
    await server(db, [row(ME, 'HAWK 2', 'numbered')]);
    await settle();
    stop();
    const again = watchCallsignNotes(db, ME, () => 'HAWK');
    await settle();
    again();
    expect(await shown(db)).toHaveLength(1);
  });

  it('a dismissed notice does not come back', async () => {
    const db = createSqlTestDb({ synced: true });
    await server(db, [row(ME, 'HAWK 2', 'numbered')]);
    const stop = watchCallsignNotes(db, ME, () => 'HAWK');
    await settle();
    await dismissNotice(db, (await shown(db))[0].id, 5);
    stop();
    const again = watchCallsignNotes(db, ME, () => 'HAWK');
    await settle();
    again();
    expect(await shown(db)).toEqual([]);
  });

  it('a kept own row adds the kept text', async () => {
    const db = createSqlTestDb({ synced: true });
    await server(db, [row(ME, 'HAWK', 'kept')]);
    const stop = watchCallsignNotes(db, ME, () => 'VIPER');
    await settle();
    stop();
    expect((await shown(db)).map((n) => n.text)).toEqual([
      "Another member of Op Northfield already goes by VIPER, so you're still HAWK there. Change it on its Team screen.",
    ]);
  });

  it('waits while the account callsign is empty, then adds the notice with it', async () => {
    const db = createSqlTestDb({ synced: true });
    let account = '';
    await server(db, [row(ME, 'HAWK 2', 'numbered')]);
    const stop = watchCallsignNotes(db, ME, () => account);
    await settle();
    expect(await shown(db)).toEqual([]);
    account = 'HAWK';
    await server(db, [row(ME, 'HAWK 2', 'numbered')]);
    await settle();
    stop();
    expect((await shown(db)).map((n) => n.text)).toEqual([
      "Another member of Op Northfield already goes by HAWK, so you're HAWK 2 there. Change it on its Team screen.",
    ]);
  });

  it("another member's note adds nothing", async () => {
    const db = createSqlTestDb({ synced: true });
    await server(db, [row(OTHER, 'HAWK 2', 'numbered'), row(ME, 'RAVEN', '')]);
    const stop = watchCallsignNotes(db, ME, () => 'RAVEN');
    await settle();
    stop();
    expect(await shown(db)).toEqual([]);
  });
});
