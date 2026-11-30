import { act, screen, waitFor } from '@testing-library/react-native';
import { Text } from 'react-native';

import type { components } from '@/lib/api/schema';
import type { AppDb } from '@/lib/db/app-db';
import { makeTestContext } from '@/lib/db/test-database';
import { DEFAULT_ACCOUNT, useAccount } from '@/stores/account';
import { setMissionSharing, useMissionSharingStore } from '@/stores/mission-sharing';
import { renderWithProviders } from '@/test-utils/render';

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
    subscription_ended_at: null, op_passes: [], live_locations: false,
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

type Running = boolean | null;

/** Opens the probe as `publicId` (signed out when null), with the server's last answer about the mission (null: none yet). */
async function accessOf(publicId: string | null, running: Running, expiresInMs: number | null = DAY) {
  const ctx = makeTestContext({ synced: true });
  await shared(ctx.db);
  if (publicId) signIn(publicId, expiresInMs);
  if (running !== null) setMissionSharing(M, sharing(running));
  await renderWithProviders(<Probe />, ctx);
}

const sharing = (running: boolean) => ({
  state: running ? ('running' as const) : ('ended' as const),
  running,
  started_at: null,
  ended_at: null,
  idle_ends_at: null,
  players: 2,
  seats: 9,
  op_pass_expires_at: null,
});

beforeEach(() => {
  useAccount.setState(DEFAULT_ACCOUNT);
  useMissionSharingStore.setState({ statuses: {} });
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

  it('a member, before the server has said: editable', async () => {
    await accessOf(ME, null);
    await waitFor(() => expect(screen.getByTestId('access')).toHaveTextContent(/^member editable/));
  });

  it('signed out: nothing shared, editable', async () => {
    await accessOf(null, null);
    await waitFor(() => expect(screen.getByTestId('access')).toHaveTextContent(/^local editable/));
  });

  it('turns view-only when the server says the mission stopped while open', async () => {
    await accessOf(ME, true);
    await waitFor(() => expect(screen.getByTestId('access')).toHaveTextContent(/^member editable/));
    await act(async () => setMissionSharing(M, sharing(false)));
    await waitFor(() => expect(screen.getByTestId('access')).toHaveTextContent(/^member view-only/));
  });
});
