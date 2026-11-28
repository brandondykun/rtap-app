/**
 * @jest-environment node
 */
import { firstValueFrom } from 'rxjs';

import { closeSqlTestDbs, createSqlTestDb } from '@/lib/db/sql-test-db';

import { observeMissionGone } from './mission-gone';
import { addNotice } from './notices';

const M = '01111111-1111-4111-8111-111111111111';

afterEach(closeSqlTestDbs);

describe('observeMissionGone', () => {
  it('a callsign notice does not make a mission gone', async () => {
    const db = createSqlTestDb({ synced: true });
    await addNotice(db, { missionId: M, missionName: 'Op Northfield', reason: 'callsign_kept', departedAt: '', now: 1, callsign: 'HAWK', otherCallsign: 'VIPER' });
    expect(await firstValueFrom(observeMissionGone(db, M))).toBeNull();
  });
});
