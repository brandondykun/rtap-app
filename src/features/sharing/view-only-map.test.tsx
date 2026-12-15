import { act, fireEvent, screen, waitFor } from '@testing-library/react-native';

import { MapScreen } from '@/features/map/MapScreen';
import { placePoint } from '@/features/map-items/commands';
import { createMission } from '@/features/missions/commands';
import type { components } from '@/lib/api/schema';
import type { AppDb } from '@/lib/db/app-db';
import { makeTestContext } from '@/lib/db/test-database';
import { DEFAULT_ACCOUNT, useAccount } from '@/stores/account';
import { INITIAL_DRAFT, useDraft } from '@/stores/draft';
import { INITIAL_MENU, topMenu, useMenu } from '@/stores/menu';
import { INITIAL_PLACING, usePlacing } from '@/stores/placing';
import { DEFAULT_SETTINGS, useSettings } from '@/stores/settings';
import { useToast } from '@/stores/toast';
import { mapboxMock } from '@/test-utils/mapbox-mock';

import { STOPPED_WHILE_OPEN } from './messages';
import { setRun } from './team-fixtures';
import { renderWithProviders } from '@/test-utils/render';

jest.mock('@rnmapbox/maps');
jest.mock('@/config/env', () => ({ getMapboxToken: () => 'pk.test' }));
const mockRouter = { push: jest.fn(), replace: jest.fn(), back: jest.fn(), canGoBack: jest.fn(() => true) };
jest.mock('expo-router', () => ({
  useRouter: () => mockRouter,
  useIsFocused: () => true,
  useNavigation: () => ({ addListener: () => () => {}, dispatch: jest.fn(), getState: () => undefined }),
  useRoute: () => ({ key: 'map' }),
  useFocusEffect: (effect: () => void | (() => void)) => jest.requireActual('react').useEffect(effect, [effect]),
}));

const ME = 'MEME-2345';
const OWNER = 'RAVN-2345';
const DAY = 86_400_000;

type User = components['schemas']['User'];
/** Signed in as `publicId`, subscribed (it makes no difference to a member: only the host pays). */
function signIn(publicId: string) {
  const user: User = {
    id: 'u-me',
    email: 'me@test',
    email_confirmed: true,
    needs_terms: false,
    public_id: publicId,
    date_joined: '2026-01-01T00:00:00Z',
    subscription: { plan: 'battalion', source: 'dev', expires_at: new Date(Date.now() + DAY).toISOString(), seats: 300 } as User['subscription'],
    subscription_ended_at: null, op_passes: [], live_locations: false, max_hosted_missions: 100,
  };
  useAccount.setState({ user });
}

async function serverMember(db: AppDb, missionId: string, publicId: string, isOwner: boolean) {
  const data = { mission_id: missionId, public_id: publicId, callsign: publicId, is_owner: isOwner ? 1 : 0, state: 'active', departure_reason: '', joined_at: '2026-11-20T00:00:00Z' };
  await db.execute('INSERT OR REPLACE INTO ps_data__synced_mission_members (id, data) VALUES (?, ?)', [`r-${publicId}`, JSON.stringify(data)]);
}

/** Op Northfield with one point, shared by RAVEN with this phone's account; `me` says which of them this phone is, and the server says whether it runs. */
async function sharedMission(me: 'owner' | 'member', running: boolean) {
  const ctx = makeTestContext({ synced: true });
  const r = await createMission(ctx, { name: 'Op Northfield' });
  if (!r.ok) throw new Error('setup');
  const p = await placePoint(ctx, { missionId: r.value.id, coord: { lat: 38.9, lon: -77 }, sidc: 'SHGPUCI--------', name: 'HOS-1' });
  if (!p.ok) throw new Error('setup');
  await serverMember(ctx.db, r.value.id, OWNER, true);
  await serverMember(ctx.db, r.value.id, ME, false);
  await setRun(ctx.db, r.value.id, running ? 'running' : 'ended');
  signIn(me === 'owner' ? OWNER : ME);
  return { ctx, missionId: r.value.id, itemId: p.value.id };
}

const ADD_TOOLS = ['UNIT', 'POINT', 'LINE', 'POLYGON'];

beforeEach(() => {
  jest.clearAllMocks();
  useMenu.setState(INITIAL_MENU);
  useDraft.setState(INITIAL_DRAFT);
  usePlacing.setState(INITIAL_PLACING);
  useSettings.setState({ ...DEFAULT_SETTINGS, longPressAddUnit: true });
  useToast.setState({ toast: null });
  useAccount.setState(DEFAULT_ACCOUNT);
});

describe('a shared mission that is not running', () => {
  it('a member: the map stays open, view only', async () => {
    const { ctx, missionId } = await sharedMission('member', false);
    await renderWithProviders(<MapScreen missionId={missionId} />, ctx);
    await waitFor(() => expect(screen.getByLabelText('UNIT')).toBeDisabled());
    await act(async () => new Promise((r) => setTimeout(r, 50)));
    expect(mockRouter.back).not.toHaveBeenCalled();
    expect(mockRouter.push).not.toHaveBeenCalledWith(expect.objectContaining({ pathname: '/missions/not-live/[missionId]' }));
  });

  it('a member opening a mission that was already stopped: view only, and no "stopped" toast', async () => {
    const { ctx, missionId } = await sharedMission('member', false);
    await renderWithProviders(<MapScreen missionId={missionId} />, ctx);
    await waitFor(() => expect(screen.getByLabelText('UNIT')).toBeDisabled());
    await act(async () => new Promise((r) => setTimeout(r, 50)));
    expect(useToast.getState().toast).toBeNull();
  });

  it('a member: stopped while open, the map says so and turns view only', async () => {
    const { ctx, missionId } = await sharedMission('member', true);
    await renderWithProviders(<MapScreen missionId={missionId} />, ctx);
    await waitFor(() => expect(screen.getByLabelText('UNIT')).toBeEnabled());
    // Enabled is also how it looks before the run state is read: let that read land first.
    await act(async () => new Promise((r) => setTimeout(r, 200)));
    await act(async () => setRun(ctx.db, missionId, 'ended'));
    await waitFor(() => expect(screen.getByLabelText('UNIT')).toBeDisabled());
    expect(useToast.getState().toast?.message).toBe(STOPPED_WHILE_OPEN);
  });

  it('a member: add tools disabled, long-press adds nothing, the item opens view-only', async () => {
    const { ctx, missionId, itemId } = await sharedMission('member', false);
    await renderWithProviders(<MapScreen missionId={missionId} />, ctx);

    await waitFor(() => expect(screen.getByLabelText('UNIT')).toBeDisabled());
    for (const tool of ADD_TOOLS) expect(screen.getByLabelText(tool)).toBeDisabled();
    // Looking around still works.
    expect(screen.getByLabelText('MEASURE')).toBeEnabled();
    expect(screen.getByLabelText('LAYERS')).toBeEnabled();

    await act(async () =>
      (mapboxMock().__props.MapView.main.onLongPress as (f: unknown) => void)({ type: 'Feature', geometry: { type: 'Point', coordinates: [-77.1, 38.95] }, properties: {} }),
    );
    expect(topMenu(useMenu.getState())).toBeNull();

    await act(async () =>
      (mapboxMock().__props.ShapeSource.points.onPress as (e: unknown) => void)({
        features: [{ properties: { id: itemId } }],
        coordinates: { latitude: 38.9, longitude: -77 },
        point: {},
      }),
    );
    // Once the item's menu has read what it shows (it waits, so nothing on it changes after).
    expect(await screen.findByRole('button', { name: 'Delete' })).toBeDisabled();
    expect(screen.getByRole('button', { name: 'Edit' })).toBeDisabled();
    // The notes can't be opened for editing.
    expect(screen.queryByRole('button', { name: 'Add notes' })).toBeNull();
    // Hiding it on this phone is still fine.
    expect(screen.getByRole('button', { name: 'Hide' })).toBeEnabled();
  });

  it('a member: Overlays can be shown or hidden, not added, renamed or deleted', async () => {
    const { ctx, missionId } = await sharedMission('member', false);
    await renderWithProviders(<MapScreen missionId={missionId} />, ctx);
    await waitFor(() => expect(screen.getByLabelText('UNIT')).toBeDisabled());
    await act(async () => useMenu.getState().openMenu('overlays', {}));
    expect(await screen.findByLabelText('Add overlay')).toBeDisabled();
    expect(screen.getByLabelText('New overlay name').props.editable).toBe(false);
    expect(screen.getByLabelText('Hide Base')).toBeTruthy();
  });

  it('its host: editable', async () => {
    const { ctx, missionId } = await sharedMission('owner', false);
    await renderWithProviders(<MapScreen missionId={missionId} />, ctx);
    await waitFor(() => expect(screen.getByLabelText('UNIT')).toBeEnabled());
    // Give the access query its turn: it stays editable.
    await act(async () => new Promise((r) => setTimeout(r, 50)));
    for (const tool of ADD_TOOLS) expect(screen.getByLabelText(tool)).toBeEnabled();
    expect(mockRouter.back).not.toHaveBeenCalled();
    expect(mockRouter.push).not.toHaveBeenCalledWith(expect.objectContaining({ pathname: '/missions/not-live/[missionId]' }));
  });

  it('running, a member: editable', async () => {
    const { ctx, missionId } = await sharedMission('member', true);
    await renderWithProviders(<MapScreen missionId={missionId} />, ctx);
    await waitFor(() => expect(screen.getByLabelText('UNIT')).toBeEnabled());
    await act(async () => new Promise((r) => setTimeout(r, 50)));
    for (const tool of ADD_TOOLS) expect(screen.getByLabelText(tool)).toBeEnabled();
    expect(mockRouter.back).not.toHaveBeenCalled();
    expect(mockRouter.push).not.toHaveBeenCalledWith(expect.objectContaining({ pathname: '/missions/not-live/[missionId]' }));
    await fireEvent.press(screen.getByLabelText('UNIT'));
    expect(screen.getByText('Tap map')).toBeTruthy();
  });
});
