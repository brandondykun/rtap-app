import { act, screen, waitFor } from '@testing-library/react-native';
import { Text } from 'react-native';

import type { components } from '@/lib/api/schema';
import type { AppDb } from '@/lib/db/app-db';
import { makeTestContext } from '@/lib/db/test-database';
import { DEFAULT_ACCOUNT, useAccount } from '@/stores/account';
import { useSyncConnection } from '@/stores/sync-connection';
import { renderWithProviders } from '@/test-utils/render';

import { CLOCK_STOP_WAIT_MS } from './mission-run';
import { setRun } from './team-fixtures';
import { useMissionAccess } from './use-mission-access';

const M = '01111111-1111-4111-8111-111111111111';
const ME = 'MEME-2345';
const OWNER = 'RAVN-2345';
const DAY = 86_400_000;

type User = components['schemas']['User'];
function signIn(publicId: string, expiresInMs: number | null) {
  const user: User = {
    id: 'u-me',
    email: 'me@test',
    email_confirmed: true,
    public_id: publicId,
    date_joined: '2026-01-01T00:00:00Z',
    subscription: expiresInMs === null ? null : ({ plan: 'battalion', source: 'dev', expires_at: new Date(Date.now() + expiresInMs).toISOString(), seats: 300 } as User['subscription']),
    subscription_ended_at: null, op_passes: [], live_locations: false, max_hosted_missions: 100,
  };
  useAccount.setState({ user });
}

async function shared(db: AppDb) {
  for (const [publicId, isOwner] of [[OWNER, true], [ME, false]] as const) {
    const data = { mission_id: M, public_id: publicId, callsign: publicId, is_owner: isOwner ? 1 : 0, state: 'active', departure_reason: '', joined_at: '2026-11-20T00:00:00Z' };
    await db.execute('INSERT OR REPLACE INTO ps_data__synced_mission_members (id, data) VALUES (?, ?)', [`r-${publicId}`, JSON.stringify(data)]);
  }
}

function Probe() {
  const { role, viewOnly, canInvite } = useMissionAccess(M);
  return <Text testID="access">{`${role} ${viewOnly ? 'view-only' : 'editable'} ${canInvite ? 'invites' : 'no-invites'}`}</Text>;
}

/** Opens the probe as `publicId` (signed out when null), with the mission running or not, as synced. */
async function accessOf(publicId: string | null, running: boolean, expiresInMs: number | null = DAY) {
  const ctx = makeTestContext({ synced: true });
  await ctx.db.execute('INSERT INTO ps_data__synced_missions (id, data) VALUES (?, ?)', [M, JSON.stringify({ name: 'Op', created_at: 1, updated_at: 1 })]);
  await shared(ctx.db);
  await setRun(ctx.db, M, running ? 'running' : 'ended');
  if (publicId) signIn(publicId, expiresInMs);
  await renderWithProviders(<Probe />, ctx);
  return ctx;
}

beforeEach(() => {
  useSyncConnection.setState({ connected: false, caughtUp: false, waitingSince: Date.now() });
  useAccount.setState(DEFAULT_ACCOUNT);
});

describe('useMissionAccess', () => {
  it('a member of a mission that is not running: view-only', async () => {
    await accessOf(ME, false);
    await waitFor(() => expect(screen.getByTestId('access')).toHaveTextContent('member view-only no-invites'));
  });

  it('a member without a subscription of a running mission: editable (only the host pays)', async () => {
    await accessOf(ME, true, null);
    await waitFor(() => expect(screen.getByTestId('access')).toHaveTextContent(/^member editable/));
  });

  it('the host of a mission that is not running: editable', async () => {
    await accessOf(OWNER, false);
    await waitFor(() => expect(screen.getByTestId('access')).toHaveTextContent('owner editable invites'));
  });

  it('signed out: nothing shared, editable', async () => {
    await accessOf(null, false);
    await waitFor(() => expect(screen.getByTestId('access')).toHaveTextContent(/^local editable/));
  });

  it('turns view-only when sync says the mission ended while open', async () => {
    const ctx = await accessOf(ME, true);
    await waitFor(() => expect(screen.getByTestId('access')).toHaveTextContent(/^member editable/));
    await act(async () => setRun(ctx.db, M, 'ended'));
    await waitFor(() => expect(screen.getByTestId('access')).toHaveTextContent(/^member view-only/));
  });

  it('turns view-only by itself when the run passes runs_until, with nothing synced, once sync has caught up', async () => {
    useSyncConnection.setState({ connected: true, caughtUp: true });
    const ctx = await accessOf(ME, true);
    const soon = new Date(Date.now() + 300).toISOString();
    await ctx.db.execute('UPDATE missions SET runs_until = ? WHERE id = ?', [soon, M]);
    await waitFor(() => expect(screen.getByTestId('access')).toHaveTextContent(/^member editable/));
    await waitFor(() => expect(screen.getByTestId('access')).toHaveTextContent(/^member view-only/), { timeout: 3000 });
  });

  it('past runs_until while sync catches up (back from a while away), it stays editable until caught up', async () => {
    useSyncConnection.setState({ connected: false, caughtUp: false, waitingSince: Date.now() });
    const ctx = await accessOf(ME, true);
    const past = new Date(Date.now() - 60_000).toISOString();
    await ctx.db.execute('UPDATE missions SET runs_until = ? WHERE id = ?', [past, M]);
    await waitFor(() => expect(screen.getByTestId('access')).toHaveTextContent(/^member editable/));
    // Caught up and still past it: the server's word, so it stopped.
    await act(async () => useSyncConnection.setState({ connected: true, caughtUp: true }));
    await waitFor(() => expect(screen.getByTestId('access')).toHaveTextContent(/^member view-only/));
  });

  it('past runs_until and unable to catch up (offline), it counts after CLOCK_STOP_WAIT_MS', async () => {
    useSyncConnection.setState({ connected: false, caughtUp: false, waitingSince: Date.now() - CLOCK_STOP_WAIT_MS + 300 });
    const ctx = await accessOf(ME, true);
    const past = new Date(Date.now() - 60_000).toISOString();
    await ctx.db.execute('UPDATE missions SET runs_until = ? WHERE id = ?', [past, M]);
    await waitFor(() => expect(screen.getByTestId('access')).toHaveTextContent(/^member editable/));
    await waitFor(() => expect(screen.getByTestId('access')).toHaveTextContent(/^member view-only/), { timeout: 3000 });
  });
});
