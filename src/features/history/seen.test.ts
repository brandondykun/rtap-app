/**
 * @jest-environment node
 */
import { firstValueFrom, type Observable, type Subscription } from 'rxjs';

import type { AppDb } from '@/lib/db/app-db';
import { insertRows } from '@/lib/db/insert-rows';
import { makeTestContext } from '@/lib/db/test-database';

import { markActivitySeen, observeActivityUnseen, readActivitySeen, startActivitySeen } from './seen';

const M1 = 'm1';
const ME = 'ME0000001';
const OTHER = 'OTHER0001';

/** Events as the sync service writes them: straight into the synced table's storage. */
async function events(db: AppDb, list: { id: number; actor?: string; subject?: string; mission?: string }[]) {
  for (const e of list) {
    const data = { mission_id: e.mission ?? M1, actor_public_id: e.actor ?? OTHER, actor_callsign: 'BRAVO', occurred_at: 1, subject: e.subject ?? 'map_item', subject_id: `i${e.id}`, action: 'created' };
    await db.execute('INSERT INTO ps_data__synced_mission_events (id, data) VALUES (?, ?)', [String(e.id), JSON.stringify(data)]);
  }
}

/** Latest value once `predicate` accepts it (rejects after 3 s). */
function until<T>(obs: Observable<T>, predicate: (value: T) => boolean): Promise<T> {
  return new Promise((resolve, reject) => {
    let sub: Subscription | undefined;
    const timer = setTimeout(() => {
      sub?.unsubscribe();
      reject(new Error('Timed out'));
    }, 3000);
    sub = obs.subscribe({
      next: (value) => {
        if (!predicate(value)) return;
        clearTimeout(timer);
        setTimeout(() => sub?.unsubscribe());
        resolve(value);
      },
      error: reject,
    });
  });
}

async function file() {
  const ctx = makeTestContext({ synced: true });
  await insertRows(ctx.db, 'missions', [{ id: M1, name: 'One', created_at: 1, updated_at: 1 }]);
  return ctx;
}

describe('activity seen', () => {
  it('starts at the newest event the first time only; marking moves it to the newest (numbers, not text order)', async () => {
    const { db } = await file();
    await events(db, [{ id: 9 }, { id: 10 }]);
    expect(await readActivitySeen(db, M1)).toBeNull();
    await startActivitySeen(db, M1, 1);
    expect(await readActivitySeen(db, M1)).toBe(10);

    await events(db, [{ id: 11 }]);
    await startActivitySeen(db, M1, 2);
    expect(await readActivitySeen(db, M1)).toBe(10);
    await markActivitySeen(db, M1, 3);
    expect(await readActivitySeen(db, M1)).toBe(11);
  });

  it('a mission with no events yet starts at 0, so its first event is new', async () => {
    const { db } = await file();
    await startActivitySeen(db, M1, 1);
    expect(await readActivitySeen(db, M1)).toBe(0);
    await events(db, [{ id: 1 }]);
    expect(await firstValueFrom(observeActivityUnseen(db, M1, ME))).toBe(true);
  });

  it("is new only for someone else's listed event past the seen one, in this mission", async () => {
    const { db } = await file();
    await events(db, [{ id: 5 }]);
    // Nothing recorded as seen yet: nothing is new.
    expect(await firstValueFrom(observeActivityUnseen(db, M1, ME))).toBe(false);
    await startActivitySeen(db, M1, 1);
    // Your own, another mission's, and a kind Activity doesn't list are never new.
    await events(db, [{ id: 6, actor: ME }, { id: 7, mission: 'm2' }, { id: 8, subject: 'member' }]);
    expect(await firstValueFrom(observeActivityUnseen(db, M1, ME))).toBe(false);

    const watching = until(observeActivityUnseen(db, M1, ME), (v) => v);
    await events(db, [{ id: 9 }]);
    expect(await watching).toBe(true);

    const cleared = until(observeActivityUnseen(db, M1, ME), (v) => !v);
    await markActivitySeen(db, M1, 2);
    expect(await cleared).toBe(false);
  });
});
