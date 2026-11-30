import { act, fireEvent, screen, waitFor } from '@testing-library/react-native';

import { MapScreen } from '@/features/map/MapScreen';
import { placePoint } from '@/features/map-items/commands';
import { createMission } from '@/features/missions/commands';
import type { components } from '@/lib/api/schema';
import type { AppDb } from '@/lib/db/app-db';
import { makeTestContext } from '@/lib/db/test-database';
import { DEFAULT_ACCOUNT, useAccount } from '@/stores/account';
import { INITIAL_DRAFT, useDraft } from '@/stores/draft';
import { useLockedMission } from '@/stores/locked-mission';
import { INITIAL_MENU, topMenu, useMenu } from '@/stores/menu';
import { INITIAL_PLACING, usePlacing } from '@/stores/placing';
import { DEFAULT_SETTINGS, useSettings } from '@/stores/settings';
import { useToast } from '@/stores/toast';
import { mapboxMock } from '@/test-utils/mapbox-mock';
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
/** Signed in as `publicId`, subscribed or with the subscription ended yesterday. */
function signIn(publicId: string, subscribed: boolean) {
  const user: User = {
    id: 'u-me',
    email: 'me@test',
    email_confirmed: true,
    public_id: publicId,
    date_joined: '2026-01-01T00:00:00Z',
    subscription: { plan: 'battalion', source: 'dev', expires_at: new Date(Date.now() + (subscribed ? DAY : -DAY)).toISOString(), seats: 300 } as User['subscription'],
    subscription_ended_at: null, op_passes: [], live_locations: false,
  };
  useAccount.setState({ user });
}

async function serverMember(db: AppDb, missionId: string, publicId: string, isOwner: boolean) {
  const data = { mission_id: missionId, public_id: publicId, callsign: publicId, is_owner: isOwner ? 1 : 0, state: 'active', departure_reason: '', joined_at: '2026-11-20T00:00:00Z' };
  await db.execute('INSERT OR REPLACE INTO ps_data__synced_mission_members (id, data) VALUES (?, ?)', [`r-${publicId}`, JSON.stringify(data)]);
}

/** Op Northfield with one point, shared by RAVEN with this phone's account; `me` says which of them this phone is. */
async function sharedMission(me: 'owner' | 'member', subscribed: boolean) {
  const ctx = makeTestContext({ synced: true });
  const r = await createMission(ctx, { name: 'Op Northfield' });
  if (!r.ok) throw new Error('setup');
  const p = await placePoint(ctx, { missionId: r.value.id, coord: { lat: 38.9, lon: -77 }, sidc: 'SHGPUCI--------', name: 'HOS-1' });
  if (!p.ok) throw new Error('setup');
  await serverMember(ctx.db, r.value.id, OWNER, true);
  await serverMember(ctx.db, r.value.id, ME, false);
  signIn(me === 'owner' ? OWNER : ME, subscribed);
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
  useLockedMission.setState({ missionId: null });
});

describe('a shared mission while the subscription has ended', () => {
  it('lapsed member: the map goes back to Missions, which asks about the locked mission', async () => {
    const { ctx, missionId } = await sharedMission('member', false);
    await renderWithProviders(<MapScreen missionId={missionId} />, ctx);
    await waitFor(() => expect(mockRouter.back).toHaveBeenCalledTimes(1));
    expect(useLockedMission.getState().missionId).toBe(missionId);
  });

  // Until it has gone back, nothing on the map can change the mission.
  it('lapsed member: add tools disabled, long-press adds nothing, the item opens view-only', async () => {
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
    expect(await screen.findByRole('button', { name: 'Edit' })).toBeDisabled();
    expect(screen.getByRole('button', { name: 'Delete' })).toBeDisabled();
    // The notes can't be opened for editing.
    expect(screen.queryByRole('button', { name: 'Add notes' })).toBeNull();
    // Hiding it on this phone is still fine.
    expect(screen.getByRole('button', { name: 'Hide' })).toBeEnabled();
  });

  it('lapsed member: Overlays can be shown or hidden, not added, renamed or deleted', async () => {
    const { ctx, missionId } = await sharedMission('member', false);
    await renderWithProviders(<MapScreen missionId={missionId} />, ctx);
    await waitFor(() => expect(screen.getByLabelText('UNIT')).toBeDisabled());
    await act(async () => useMenu.getState().openMenu('overlays', {}));
    expect(await screen.findByLabelText('Add overlay')).toBeDisabled();
    expect(screen.getByLabelText('New overlay name').props.editable).toBe(false);
    expect(screen.getByLabelText('Hide Base')).toBeTruthy();
  });

  it('lapsed owner: editable, and it stays on the map', async () => {
    const { ctx, missionId } = await sharedMission('owner', false);
    await renderWithProviders(<MapScreen missionId={missionId} />, ctx);
    await waitFor(() => expect(screen.getByLabelText('UNIT')).toBeEnabled());
    // Give the access query its turn: it stays editable.
    await act(async () => new Promise((r) => setTimeout(r, 50)));
    for (const tool of ADD_TOOLS) expect(screen.getByLabelText(tool)).toBeEnabled();
    expect(mockRouter.back).not.toHaveBeenCalled();
    expect(useLockedMission.getState().missionId).toBeNull();
  });

  it('subscribed member: editable, and it stays on the map', async () => {
    const { ctx, missionId } = await sharedMission('member', true);
    await renderWithProviders(<MapScreen missionId={missionId} />, ctx);
    await waitFor(() => expect(screen.getByLabelText('UNIT')).toBeEnabled());
    await act(async () => new Promise((r) => setTimeout(r, 50)));
    for (const tool of ADD_TOOLS) expect(screen.getByLabelText(tool)).toBeEnabled();
    expect(mockRouter.back).not.toHaveBeenCalled();
    expect(useLockedMission.getState().missionId).toBeNull();
    await fireEvent.press(screen.getByLabelText('UNIT'));
    expect(screen.getByText('Tap map')).toBeTruthy();
  });
});
