import { fireEvent, screen, waitFor } from '@testing-library/react-native';

import * as sharingApi from '@/features/sharing/api';
import { CALLSIGN_REQUIRED } from '@/features/sharing/api';
import type { components } from '@/lib/api/schema';
import type { AppDb } from '@/lib/db/app-db';
import { makeTestContext } from '@/lib/db/test-database';
import { DEFAULT_ACCOUNT, useAccount } from '@/stores/account';
import { useInvitesStore } from '@/stores/invites';
import { DEFAULT_PROFILE, useProfile } from '@/stores/profile';
import { DEFAULT_SETTINGS, useSettings } from '@/stores/settings';
import { useToast } from '@/stores/toast';
import { renderWithProviders } from '@/test-utils/render';

import { createMission } from './commands';
import { MissionsScreen } from './MissionsScreen';

const mockRouter = { push: jest.fn(), replace: jest.fn(), back: jest.fn(), canGoBack: jest.fn(() => true) };
jest.mock('expo-router', () => ({
  useRouter: () => mockRouter,
  useIsFocused: () => true,
  useFocusEffect: (effect: () => void) => (jest.requireActual('react') as typeof import('react')).useEffect(effect, [effect]),
}));
jest.mock('@/features/sharing/open-scanner', () => ({ openScanner: jest.fn() }));
jest.mock('@/features/sharing/api', () => ({
  ...jest.requireActual('@/features/sharing/api'),
  myInvites: jest.fn(async () => ({ ok: true, value: [] })),
  myRequests: jest.fn(async () => ({ ok: true, value: [] })),
  leaveMission: jest.fn(async () => ({ ok: true, value: undefined })),
}));

const consoleError = console.error;
beforeAll(() => {
  jest.spyOn(console, 'error').mockImplementation((...args: unknown[]) => {
    if (typeof args[0] === 'string' && args[0].includes('Some of the callbacks in the gesture are worklets')) return;
    consoleError(...args);
  });
});

const ME = 'MEME-2345';
const OWNER = 'RAVN-2345';
type User = components['schemas']['User'];

beforeEach(() => {
  jest.clearAllMocks();
  useSettings.setState(DEFAULT_SETTINGS);
  useProfile.setState({ ...DEFAULT_PROFILE, callsignPrompted: true });
  useToast.setState({ toast: null });
  useInvitesStore.setState({ invites: [], requests: [] });
  useAccount.setState({
    ...DEFAULT_ACCOUNT,
    user: { id: 'u-me', email: 'me@test', email_confirmed: true, public_id: ME, date_joined: '2026-01-01T00:00:00Z', subscription: null } as User,
  });
});

async function member(db: AppDb, missionId: string, publicId: string, isOwner: boolean, state = 'active') {
  const data = { mission_id: missionId, public_id: publicId, callsign: publicId, is_owner: isOwner ? 1 : 0, state, departure_reason: '', joined_at: '2026-11-20T00:00:00Z' };
  await db.execute('INSERT OR REPLACE INTO ps_data__synced_mission_members (id, data) VALUES (?, ?)', [`${missionId}-${publicId}`, JSON.stringify(data)]);
}

/** Op Shared (RAVEN's, this account a member), Op Mine (this account's, shared), Op Local (not shared), Op Gone (departing). */
async function setup() {
  const ctx = makeTestContext({ synced: true });
  const ids: Record<string, string> = {};
  for (const name of ['Op Shared', 'Op Mine', 'Op Local', 'Op Gone']) {
    const r = await createMission(ctx, { name });
    if (!r.ok) throw new Error('setup');
    ids[name] = r.value.id;
  }
  await member(ctx.db, ids['Op Shared'], OWNER, true);
  await member(ctx.db, ids['Op Shared'], ME, false);
  await member(ctx.db, ids['Op Mine'], ME, true);
  await member(ctx.db, ids['Op Mine'], OWNER, false);
  await member(ctx.db, ids['Op Gone'], OWNER, true);
  await member(ctx.db, ids['Op Gone'], ME, false, 'departing');
  await renderWithProviders(<MissionsScreen />, ctx);
  await screen.findByLabelText('Open Op Shared');
  // The roles arrive with the members query.
  await waitFor(() => expect(screen.getByLabelText('Leave Op Shared')).toBeTruthy());
  return { ctx, ids };
}

const actionsOf = (name: string) => (screen.getByLabelText(`Open ${name}`).props.accessibilityActions ?? []).map((a: { name: string }) => a.name);

describe('MissionsScreen: what each role may do to a mission', () => {
  it("a member's mission offers Leave, not Delete, and no Rename", async () => {
    await setup();
    expect(screen.queryByLabelText('Delete Op Shared')).toBeNull();
    expect(screen.queryByLabelText('Edit Op Shared')).toBeNull();
    expect(actionsOf('Op Shared')).toEqual(['leave']);
  });

  it('the owner and a local mission keep Edit and Delete', async () => {
    await setup();
    for (const name of ['Op Mine', 'Op Local']) {
      expect(screen.getByLabelText(`Edit ${name}`)).toBeTruthy();
      expect(screen.getByLabelText(`Delete ${name}`)).toBeTruthy();
      expect(screen.queryByLabelText(`Leave ${name}`)).toBeNull();
      expect(actionsOf(name)).toEqual(['rename', 'delete']);
    }
  });

  it('a departing mission offers neither', async () => {
    await setup();
    for (const label of ['Edit', 'Delete', 'Leave']) expect(screen.queryByLabelText(`${label} Op Gone`)).toBeNull();
    expect(actionsOf('Op Gone')).toEqual([]);
  });

  it('Leave confirms with the Team copy, then leaves through the leave flow (a copy is kept)', async () => {
    const { ctx, ids } = await setup();
    await fireEvent.press(screen.getByLabelText('Leave Op Shared'));
    expect(screen.getByText('Leave Op Shared? Your copy is kept on this phone.')).toBeTruthy();
    await fireEvent.press(screen.getByRole('button', { name: 'Leave' }));
    await waitFor(() => expect(sharingApi.leaveMission).toHaveBeenCalledWith(ids['Op Shared']));
    // The copy (keeping the name) is the user's own; the original stays until sync takes it, hidden.
    await waitFor(async () => expect(await ctx.db.getAll('SELECT id FROM missions WHERE name = ? AND created_by = ?', ['Op Shared', ME])).toHaveLength(1));
    await waitFor(() => expect(screen.queryByText('Leave Op Shared? Your copy is kept on this phone.')).toBeNull());
  });

  it('a Leave with no answer keeps the dialog with the reason, and says the copy stays', async () => {
    jest.mocked(sharingApi.leaveMission).mockResolvedValueOnce({ ok: false, error: { code: 'offline', message: 'No connection. Try again.' } });
    await setup();
    await fireEvent.press(screen.getByLabelText('Leave Op Shared'));
    await fireEvent.press(screen.getByRole('button', { name: 'Leave' }));
    expect(await screen.findByText('No connection. Try again. A copy is kept on this phone.')).toBeTruthy();
  });

  it('a refused Leave keeps the dialog with the reason, and no second card', async () => {
    jest.mocked(sharingApi.leaveMission).mockResolvedValueOnce({ ok: false, error: { code: 'callsign_required', message: 'server text' } });
    const { ctx } = await setup();
    await fireEvent.press(screen.getByLabelText('Leave Op Shared'));
    await fireEvent.press(screen.getByRole('button', { name: 'Leave' }));
    expect(await screen.findByText(CALLSIGN_REQUIRED)).toBeTruthy();
    expect(await ctx.db.getAll('SELECT id FROM missions WHERE name = ?', ['Op Shared'])).toHaveLength(1);
    await waitFor(() => expect(screen.getAllByLabelText('Open Op Shared')).toHaveLength(1));
  });
});
