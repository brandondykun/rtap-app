import { act, fireEvent, screen, waitFor, within } from '@testing-library/react-native';
import * as Haptics from 'expo-haptics';
import * as Location from 'expo-location';
import { AppState, type AppStateStatus, StyleSheet } from 'react-native';
import { BehaviorSubject } from 'rxjs';

import { mgrsFieldsFor } from '@/components/menu/mgrs-fields';
import { placeLine, placePoint, placePolygon } from '@/features/map-items/commands';
import { hiddenFilter } from '@/features/map-items/selectors';
import { createMission } from '@/features/missions/commands';
import { addNotice } from '@/features/sharing/notices';
import * as roles from '@/features/sharing/roles';
import * as openMissionModule from '@/features/missions/open-mission';
import { getMissionCamera } from '@/features/missions/repository';
import { elevationAt } from '@/features/map/terrain/elevation';
import { DEFAULT_ACCOUNT, useAccount } from '@/stores/account';
import { INITIAL_GPS_AVERAGE, useGpsAverage } from '@/stores/gps-average';
import { useInvitesStore } from '@/stores/invites';
import { useToast } from '@/stores/toast';
import { INITIAL_DRAFT, useDraft } from '@/stores/draft';
import { INITIAL_MANUAL_ENTRY, useManualEntry } from '@/stores/manual-entry';
import { DEFAULT_MY_LOCATION, useMyLocation } from '@/stores/my-location';
import { useInteraction } from '@/stores/interaction';
import { INITIAL_OP, useOp } from '@/stores/op';
import { INITIAL_MEASURE, useMeasure } from '@/stores/measure';
import { INITIAL_QUICK_PLOT, useQuickPlot } from '@/stores/quick-plot';
import { INITIAL_MENU, topMenu, useMenu } from '@/stores/menu';
import { INITIAL_PLACING, usePlacing } from '@/stores/placing';
import { INITIAL_PRESENCE, usePresence } from '@/stores/presence';
import { CommandContextProvider } from '@/lib/db/command-context-provider';
import { makeTestContext } from '@/lib/db/test-database';
import { mapboxMock } from '@/test-utils/mapbox-mock';
import { DEFAULT_SETTINGS, useSettings } from '@/stores/settings';
import { renderWithProviders } from '@/test-utils/render';
import { ThemeProvider } from '@/theme/ThemeProvider';

import { MapScreen } from './MapScreen';

jest.mock('@rnmapbox/maps');

let mockToken: string | null = 'pk.test';
jest.mock('@/config/env', () => ({ getMapboxToken: () => mockToken }));

const mockRouter = { push: jest.fn(), replace: jest.fn(), back: jest.fn(), canGoBack: jest.fn(() => true) };
const mockFocus = { focused: true };
jest.mock('expo-router', () => ({
  useRouter: () => mockRouter,
  useIsFocused: () => mockFocus.focused,
  useNavigation: () => ({ addListener: () => () => {}, dispatch: jest.fn(), getState: () => undefined }),
  useRoute: () => ({ key: 'map' }),
  useFocusEffect: (effect: () => void | (() => void)) => jest.requireActual('react').useEffect(effect, [effect]),
}));

beforeEach(() => {
  jest.clearAllMocks();
  mockFocus.focused = true;
  mockToken = 'pk.test';
  useMenu.setState(INITIAL_MENU);
  useDraft.setState(INITIAL_DRAFT);
  useMeasure.setState(INITIAL_MEASURE);
  useQuickPlot.setState(INITIAL_QUICK_PLOT);
  usePlacing.setState(INITIAL_PLACING);
  usePresence.setState(INITIAL_PRESENCE);
  // Long-press is off by default; these tests exercise it.
  useSettings.setState({ ...DEFAULT_SETTINGS, longPressAddUnit: true });
  useOp.setState(INITIAL_OP);
  useManualEntry.setState(INITIAL_MANUAL_ENTRY);
  // A real phone has a GPS fix only with location on: tests that publish a fix run with permission granted.
  jest.mocked(Location.requestForegroundPermissionsAsync).mockResolvedValue({ status: 'granted', granted: true } as never);
  useMyLocation.setState(DEFAULT_MY_LOCATION);
  useGpsAverage.setState(INITIAL_GPS_AVERAGE);
  useToast.setState({ toast: null });
  useAccount.setState(DEFAULT_ACCOUNT);
});

describe('MapScreen', () => {
  it('dots the Menu button while the accounts note is to be shown, and not once it is answered', async () => {
    const ctx = makeTestContext();
    const r = await createMission(ctx, { name: 'Op Iron' });
    if (!r.ok) throw new Error('setup');
    useAccount.setState({ accountsNote: 'show' });
    await renderWithProviders(<MapScreen missionId={r.value.id} />, ctx);
    expect(await screen.findByTestId('menu-dot')).toBeTruthy();
    await act(async () => useAccount.getState().answerAccountsNote());
    expect(screen.queryByTestId('menu-dot')).toBeNull();
  });

  it('tells, once, that the sign-in ended, then clears the notice', async () => {
    const ctx = makeTestContext();
    const r = await createMission(ctx, { name: 'Op Iron' });
    if (!r.ok) throw new Error('setup');
    useAccount.setState({ sessionEndedNotice: true });
    await renderWithProviders(<MapScreen missionId={r.value.id} />, ctx);
    await waitFor(() => expect(useToast.getState().toast).toMatchObject({ kind: 'info', message: 'Your sign-in ended. Sign in again to use your account.' }));
    expect(useAccount.getState().sessionEndedNotice).toBe(false);
    const first = useToast.getState().toast?.id;
    await act(async () => useAccount.setState({ user: null }));
    expect(useToast.getState().toast?.id).toBe(first);
  });

  it('shows toasts only while on top, and drops the one it showed when another screen opens over it', async () => {
    const ctx = makeTestContext();
    const r = await createMission(ctx, { name: 'Op Iron' });
    if (!r.ok) throw new Error('setup');
    const view = await renderWithProviders(<MapScreen missionId={r.value.id} />, ctx);
    await screen.findByTestId('map-view');
    await act(async () => useToast.getState().show('Point deleted.', 'info', { sticky: true }));
    expect(screen.getByText('Point deleted.')).toBeTruthy();
    mockFocus.focused = false;
    await view.rerender(
      <CommandContextProvider value={ctx}>
        <ThemeProvider theme="dark">
          <MapScreen missionId={r.value.id} />
        </ThemeProvider>
      </CommandContextProvider>,
    );
    expect(screen.queryByText('Point deleted.')).toBeNull();
    expect(useToast.getState().toast).toBeNull();
    await act(async () => useToast.getState().show('Raised under it.', 'info'));
    expect(screen.queryByText('Raised under it.')).toBeNull();
  });

  it('answers ground elevation lookups from the map view', async () => {
    const ctx = makeTestContext();
    const r = await createMission(ctx, { name: 'Op Iron' });
    if (!r.ok) throw new Error('setup');
    await renderWithProviders(<MapScreen missionId={r.value.id} />, ctx);
    await screen.findByTestId('map-view');
    mapboxMock().__map.queryTerrainElevation.mockResolvedValueOnce(205);
    expect(await elevationAt({ lat: 38.9, lon: -77 })).toBe(205);
    expect(mapboxMock().__map.queryTerrainElevation).toHaveBeenCalledWith([-77, 38.9]);
  });

  async function openMap() {
    const ctx = makeTestContext();
    const r = await createMission(ctx, { name: 'Op Iron' });
    if (!r.ok) throw new Error('setup');
    await renderWithProviders(<MapScreen missionId={r.value.id} />, ctx);
    await screen.findByTestId('map-view');
  }

  it('starts averaging from AVG and shows the keep-still message, closable', async () => {
    await openMap();
    await fireEvent.press(screen.getByLabelText('AVG'));
    expect(useGpsAverage.getState().phase).toBe('averaging');
    expect(screen.getByLabelText('AVG')).toBeSelected();
    expect(useToast.getState().toast).toEqual(expect.objectContaining({ title: 'HOLD STILL', message: 'Accuracy improves over a few minutes', kind: 'average', sticky: true }));
    expect(screen.getByText('HOLD STILL')).toBeTruthy();
  });

  it('pauses from AVG rather than turning off, offering Resume and Stop, so a stray tap loses nothing', async () => {
    await openMap();
    await fireEvent.press(screen.getByLabelText('AVG'));
    await fireEvent.press(screen.getByLabelText('AVG'));
    expect(useGpsAverage.getState()).toMatchObject({ phase: 'paused', pausedBy: 'user' });
    // Another tap while paused does not turn it off either: only Stop does.
    await fireEvent.press(screen.getByLabelText('AVG'));
    expect(useGpsAverage.getState().phase).toBe('paused');
    await fireEvent.press(screen.getByRole('button', { name: 'Resume' }));
    expect(useGpsAverage.getState().phase).toBe('averaging');
    await fireEvent.press(screen.getByLabelText('AVG'));
    await fireEvent.press(screen.getByRole('button', { name: 'Stop' }));
    expect(useGpsAverage.getState().phase).toBe('off');
  });

  it('does not average on the Manual source, and says why', async () => {
    await openMap();
    await act(async () => useMyLocation.setState({ source: 'manual' }));
    await fireEvent.press(screen.getByLabelText('AVG'));
    expect(useGpsAverage.getState().phase).toBe('off');
    expect(useToast.getState().toast).toEqual(expect.objectContaining({ message: 'Averaging needs GPS. Switch your location to GPS first.', sticky: false }));
  });

  it('keeps averaging when another tool is picked', async () => {
    await openMap();
    await fireEvent.press(screen.getByLabelText('AVG'));
    await fireEvent.press(screen.getByLabelText('POINT'));
    expect(useGpsAverage.getState().phase).toBe('averaging');
  });

  it('offers Activity on a mission that stays on this device, with no account: its own recent changes', async () => {
    const ctx = makeTestContext();
    const r = await createMission(ctx, { name: 'Op Iron' });
    if (!r.ok) throw new Error('setup');
    await renderWithProviders(<MapScreen missionId={r.value.id} />, ctx);
    await screen.findByTestId('map-view');
    expect(screen.getByLabelText('Activity')).toBeTruthy();
  });

  it('tilts the map into 3D from the toolbar and back to flat', async () => {
    const ctx = makeTestContext();
    const r = await createMission(ctx, { name: 'Op Iron' });
    if (!r.ok) throw new Error('setup');
    await renderWithProviders(<MapScreen missionId={r.value.id} />, ctx);
    await screen.findByTestId('map-view');
    mapboxMock().__camera.setCamera.mockClear();
    await fireEvent.press(screen.getByLabelText('3D'));
    expect(useSettings.getState().terrain3d).toBe(true);
    expect(mapboxMock().__camera.setCamera).toHaveBeenLastCalledWith(expect.objectContaining({ pitch: 60, animationDuration: 600 }));
    await fireEvent.press(screen.getByLabelText('3D'));
    expect(useSettings.getState().terrain3d).toBe(false);
    expect(mapboxMock().__camera.setCamera).toHaveBeenLastCalledWith(expect.objectContaining({ pitch: 0 }));
  });

  it('opens a mission on its map with the shell around it', async () => {
    const ctx = makeTestContext();
    const r = await createMission(ctx, { name: 'Op Iron' });
    if (!r.ok) throw new Error('setup');
    await renderWithProviders(<MapScreen missionId={r.value.id} />, ctx);

    expect(await screen.findByTestId('map-view')).toBeTruthy();
    expect(screen.getByTestId('toolbar')).toBeTruthy();
    expect(screen.getByTestId('readout-coordinate')).toBeTruthy();
    expect(screen.getByLabelText('Recenter on me')).toBeTruthy();
    expect(mapboxMock().__props.ShapeSource.points).toBeDefined();
    expect(mapboxMock().__props.ShapeSource.self).toBeDefined();
  });

  it('pops a stale mission link back to the existing list', async () => {
    await renderWithProviders(<MapScreen missionId="deleted-or-unknown" />);
    await waitFor(() => expect(mockRouter.back).toHaveBeenCalled());
    expect(mockRouter.replace).not.toHaveBeenCalled();
    expect(screen.queryByTestId('map-view')).toBeNull();
  });

  it('replaces with the list when a stale link is the stack root', async () => {
    mockRouter.canGoBack.mockReturnValue(false);
    await renderWithProviders(<MapScreen missionId="deleted-or-unknown" />);
    await waitFor(() => expect(mockRouter.replace).toHaveBeenCalledWith('/'));
    expect(mockRouter.back).not.toHaveBeenCalled();
    mockRouter.canGoBack.mockReturnValue(true);
  });

  it("a missing mission doesn't navigate while the screen isn't focused", async () => {
    // A switch under the account screens: the mission isn't in the new file, and the screens over the map must stay.
    mockFocus.focused = false;
    const opening = jest.spyOn(openMissionModule, 'openMission');
    const view = await renderWithProviders(<MapScreen missionId="in-the-other-file" />);
    await waitFor(() => expect(opening).toHaveBeenCalled());
    // The mission has been looked up and found missing.
    await act(async () => {
      await expect(opening.mock.results[0].value).resolves.toEqual({ status: 'missing' });
    });
    expect(mockRouter.back).not.toHaveBeenCalled();
    expect(mockRouter.replace).not.toHaveBeenCalled();
    expect(screen.queryByTestId('map-view')).toBeNull();

    // Back in focus with the mission still missing, it returns to the list.
    mockFocus.focused = true;
    await view.rerender(
      <CommandContextProvider value={view.ctx}>
        <ThemeProvider theme="dark">
          <MapScreen missionId="in-the-other-file" />
        </ThemeProvider>
      </CommandContextProvider>,
    );
    await waitFor(() => expect(mockRouter.back).toHaveBeenCalled());
    opening.mockRestore();
  });

  describe('the mission goes while its map is open', () => {
    /** Op Iron open on its map, and the departure as the phone records it: a notice, and the original hidden. */
    async function openThenGo(reason: 'removed' | 'force_removed' | 'mission_deleted', { copy }: { copy: boolean }) {
      const ctx = makeTestContext();
      const r = await createMission(ctx, { name: 'Op Iron' });
      const c = copy ? await createMission(ctx, { name: 'Op Iron' }) : null;
      if (!r.ok || (c && !c.ok)) throw new Error('setup');
      const view = await renderWithProviders(<MapScreen missionId={r.value.id} />, ctx);
      await screen.findByTestId('map-view');
      const copyId = c && c.ok ? c.value.id : null;
      await act(async () => {
        await addNotice(ctx.db, { missionId: r.value.id, missionName: 'Op Iron', reason, departedAt: '', now: Date.now() });
        await ctx.db.execute('INSERT INTO departed_missions (id, mission_id, departed_at, created_at, copy_id) VALUES (?, ?, ?, ?, ?)', [r.value.id, r.value.id, '', 1, copyId]);
      });
      return { ctx, view, missionId: r.value.id, copyId };
    }

    const sheet = (missionId: string, reason: string, copyId: string | null) => ({
      pathname: '/missions/gone/[missionId]',
      params: { missionId, reason, name: 'Op Iron', copyId: copyId ?? '' },
    });

    it('removed with a copy: opens the gone sheet over the map, with why and the copy', async () => {
      const { missionId, copyId } = await openThenGo('removed', { copy: true });
      await waitFor(() => expect(mockRouter.push).toHaveBeenCalledWith(sheet(missionId, 'removed', copyId)));
      expect(mockRouter.replace).not.toHaveBeenCalled();
      expect(mockRouter.back).not.toHaveBeenCalled();
    });

    it('force removed (no copy): opens the sheet once, and the map stays when sync takes the mission off', async () => {
      const { ctx, missionId } = await openThenGo('force_removed', { copy: false });
      await waitFor(() => expect(mockRouter.push).toHaveBeenCalledWith(sheet(missionId, 'force_removed', null)));
      await act(async () => {
        await ctx.db.execute('DELETE FROM departed_missions WHERE mission_id = ?', [missionId]);
        await ctx.db.execute('DELETE FROM missions WHERE id = ?', [missionId]);
      });
      expect(mockRouter.push).toHaveBeenCalledTimes(1);
      expect(mockRouter.back).not.toHaveBeenCalled();
    });

    it('deleted by its owner: the sheet says why', async () => {
      const { missionId, copyId } = await openThenGo('mission_deleted', { copy: true });
      await waitFor(() => expect(mockRouter.push).toHaveBeenCalledWith(sheet(missionId, 'mission_deleted', copyId)));
    });

    describe('left on another device (the person did it): no popup', () => {
      async function openThenLeftElsewhere({ copy }: { copy: boolean }) {
        const ctx = makeTestContext();
        const r = await createMission(ctx, { name: 'Op Iron' });
        const c = copy ? await createMission(ctx, { name: 'Op Iron' }) : null;
        if (!r.ok || (c && !c.ok)) throw new Error('setup');
        const copyId = c && c.ok ? c.value.id : null;
        await renderWithProviders(<MapScreen missionId={r.value.id} />, ctx);
        await screen.findByTestId('map-view');
        await act(async () => {
          // As this device records it: its own copy made, the original hidden, and a dismissed notice.
          await ctx.db.execute('INSERT INTO departed_missions (id, mission_id, departed_at, created_at, copy_id) VALUES (?, ?, ?, ?, ?)', [r.value.id, r.value.id, '', 1, copyId]);
          await addNotice(ctx.db, { missionId: r.value.id, missionName: 'Op Iron', reason: copy ? 'left' : 'left_no_copy', departedAt: '', now: Date.now(), dismissed: true });
        });
        return { ctx, copyId };
      }

      it('with the copy on the device: switches the map to it', async () => {
        const { copyId } = await openThenLeftElsewhere({ copy: true });
        await waitFor(() => expect(mockRouter.replace).toHaveBeenCalledWith({ pathname: '/missions/[missionId]', params: { missionId: copyId } }));
        expect(mockRouter.push).not.toHaveBeenCalled();
      });

      it('without a copy: back to Missions', async () => {
        await openThenLeftElsewhere({ copy: false });
        await waitFor(() => expect(mockRouter.back).toHaveBeenCalled());
        expect(mockRouter.push).not.toHaveBeenCalled();
      });
    });

    it("isn't opened while another screen is over the map", async () => {
      mockFocus.focused = false;
      await openThenGo('removed', { copy: true });
      await act(async () => {});
      expect(mockRouter.push).not.toHaveBeenCalled();
    });
  });

  it('shows a setup error without a Mapbox token and goes back from it', async () => {
    mockToken = null;
    await renderWithProviders(<MapScreen missionId="any" />);
    expect(screen.getByText('Mapbox token missing')).toBeTruthy();
    await fireEvent.press(screen.getByRole('button'));
    expect(mockRouter.back).toHaveBeenCalled();
  });

  it('opens the app menu from the toolbar and switches mission from it', async () => {
    const ctx = makeTestContext();
    const r = await createMission(ctx, { name: 'Op Iron' });
    if (!r.ok) throw new Error('setup');
    await renderWithProviders(<MapScreen missionId={r.value.id} />, ctx);
    await fireEvent.press(await screen.findByLabelText('Menu'));
    await fireEvent.press(await screen.findByText('Back to missions'));
    expect(mockRouter.back).toHaveBeenCalled();
  });

  it('pads the camera and keeps the readout, without your grid card, while a panel is open', async () => {
    const ctx = makeTestContext();
    const r = await createMission(ctx, { name: 'Op Iron' });
    if (!r.ok) throw new Error('setup');
    await renderWithProviders(<MapScreen missionId={r.value.id} />, ctx);
    await screen.findByTestId('map-view');
    mapboxMock().__camera.setCamera.mockClear();

    await fireEvent.press(screen.getByLabelText('Menu'));
    await waitFor(() =>
      expect(mapboxMock().__camera.setCamera).toHaveBeenCalledWith(
        expect.objectContaining({ padding: expect.objectContaining({ paddingBottom: expect.any(Number) }) }),
      ),
    );
    const padded = mapboxMock().__camera.setCamera.mock.calls.at(-1)?.[0] as { padding: { paddingBottom: number } };
    expect(padded.padding.paddingBottom).toBeGreaterThan(0);
    // Both cards stay while a panel is open.
    expect(screen.getByTestId('readout-coordinate')).toBeTruthy();
    expect(screen.getByTestId('dock-self')).toBeTruthy();

    await act(async () => useMenu.getState().closeMenu());
    await waitFor(() =>
      expect(mapboxMock().__camera.setCamera).toHaveBeenLastCalledWith(
        expect.objectContaining({ padding: { paddingTop: 0, paddingRight: 0, paddingBottom: 0, paddingLeft: 0 } }),
      ),
    );
    expect(screen.getByTestId('readout-coordinate')).toBeTruthy();
    expect(screen.getByTestId('dock-self')).toBeTruthy();
  });

  it('drops the CTR row when Show center grid is off', async () => {
    const ctx = makeTestContext();
    const r = await createMission(ctx, { name: 'Op Iron' });
    if (!r.ok) throw new Error('setup');
    await renderWithProviders(<MapScreen missionId={r.value.id} />, ctx);
    expect(await screen.findByTestId('dock-center')).toBeTruthy();
    await act(async () => useSettings.getState().setShowCenterGrid(false));
    expect(screen.queryByTestId('dock-center')).toBeNull();
    expect(screen.getByTestId('dock-self')).toBeTruthy();
  });

  it('keeps the recenter zoom (follow effect does not override it)', async () => {
    const ctx = makeTestContext();
    const r = await createMission(ctx, { name: 'Op Iron' });
    if (!r.ok) throw new Error('setup');
    await renderWithProviders(<MapScreen missionId={r.value.id} />, ctx);
    await screen.findByTestId('map-view');
    await act(async () =>
      usePresence.getState().setSelfPosition({ position: { lat: 38.9, lon: -77 }, accuracyM: 5, timestamp: 1 }),
    );
    mapboxMock().__camera.setCamera.mockClear();
    await fireEvent.press(screen.getByLabelText('Recenter on me'));
    const calls = mapboxMock().__camera.setCamera.mock.calls;
    expect(calls.length).toBeGreaterThan(0);
    expect(calls[calls.length - 1][0]).toHaveProperty('zoomLevel');
  });

  it('following, does not move the camera for GPS jitter, and follows once the fixes add up to a visible move', async () => {
    const ctx = makeTestContext();
    const r = await createMission(ctx, { name: 'Op Iron' });
    if (!r.ok) throw new Error('setup');
    await renderWithProviders(<MapScreen missionId={r.value.id} />, ctx);
    await screen.findByTestId('map-view');
    const fix = (lat: number) => usePresence.getState().setSelfPosition({ position: { lat, lon: -77 }, accuracyM: 5, timestamp: 1 });
    await act(async () => fix(38.9));
    await fireEvent.press(screen.getByLabelText('Recenter on me'));
    await act(async () => useInteraction.getState().setCamera({ center: { lat: 38.9, lon: -77 }, zoom: 15, bearing: 0 }));
    const centers = () =>
      mapboxMock().__camera.setCamera.mock.calls.map((c) => (c[0] as { centerCoordinate?: number[] }).centerCoordinate).filter(Boolean);
    mapboxMock().__camera.setCamera.mockClear();
    // About 1 m, then 1.5 m from where the map was centered: under a point (≈1.9 m) at zoom 15.
    await act(async () => fix(38.900009));
    await act(async () => fix(38.9000135));
    expect(centers()).toEqual([]);
    // About 4 m: the map follows.
    await act(async () => fix(38.900036));
    expect(centers()).toEqual([[-77, 38.900036]]);
  });

  describe('camera persistence', () => {
    const state = (gesture: boolean) => ({
      properties: { center: [-77, 38.9], zoom: 11, heading: 10 },
      gestures: { isGestureActive: gesture },
    });

    it('does not save an untouched camera', async () => {
      const ctx = makeTestContext();
      const r = await createMission(ctx, { name: 'Op Iron' });
      if (!r.ok) throw new Error('setup');
      const { unmount } = await renderWithProviders(<MapScreen missionId={r.value.id} />, ctx);
      await screen.findByTestId('map-view');
      const { onMapIdle } = mapboxMock().__props.MapView.main as { onMapIdle: (s: unknown) => void };
      await act(async () => onMapIdle(state(false)));
      await unmount();
      expect(await getMissionCamera(ctx.db, r.value.id)).toBeNull();
    });

    it('saves a camera the user moved', async () => {
      const ctx = makeTestContext();
      const r = await createMission(ctx, { name: 'Op Iron' });
      if (!r.ok) throw new Error('setup');
      const { unmount } = await renderWithProviders(<MapScreen missionId={r.value.id} />, ctx);
      await screen.findByTestId('map-view');
      const props = mapboxMock().__props.MapView.main as {
        onCameraChanged: (s: unknown) => void;
        onMapIdle: (s: unknown) => void;
      };
      await act(async () => props.onCameraChanged(state(true)));
      await act(async () => props.onMapIdle(state(false)));
      await unmount();
      await waitFor(async () =>
        expect(await getMissionCamera(ctx.db, r.value.id)).toEqual({ center: { lat: 38.9, lon: -77 }, zoom: 11, bearing: 10 }),
      );
    });

    it('an account switch under the map unmounts it at once: the new file gets none of the old mission\'s camera', async () => {
      const before = makeTestContext();
      const r = await createMission(before, { name: 'Op Iron' });
      if (!r.ok) throw new Error('setup');
      const view = await renderWithProviders(<MapScreen missionId={r.value.id} />, before);
      await screen.findByTestId('map-view');
      // The user moved the map; the account screens then open over it (not focused) and the sign-in switches files.
      mockFocus.focused = false;
      const moved = mapboxMock().__props.MapView.main as { onCameraChanged: (s: unknown) => void };
      await act(async () => moved.onCameraChanged(state(true)));
      const after = makeTestContext();
      await view.rerender(
        <CommandContextProvider value={after}>
          <ThemeProvider theme="dark">
            <MapScreen missionId={r.value.id} />
          </ThemeProvider>
        </CommandContextProvider>,
      );
      expect(screen.queryByTestId('map-view')).toBeNull();
      // Whatever the map still reports goes nowhere near the new file.
      const latest = mapboxMock().__props.MapView.main as { onCameraChanged: (s: unknown) => void; onMapIdle: (s: unknown) => void };
      await act(async () => latest.onCameraChanged(state(true)));
      await act(async () => latest.onMapIdle(state(false)));
      await view.unmount();
      // Long enough for a camera save to land (without the fix, one does).
      await act(async () => {
        await new Promise((resolve) => setTimeout(resolve, 500));
      });
      expect(await after.db.getAll('SELECT * FROM mission_view_state')).toEqual([]);
    });

    it('saves the live camera when backgrounded before the map goes idle', async () => {
      const listeners: ((s: AppStateStatus) => void)[] = [];
      const spy = jest.spyOn(AppState, 'addEventListener').mockImplementation((_type, cb) => {
        listeners.push(cb as (s: AppStateStatus) => void);
        return { remove: jest.fn() };
      });
      const ctx = makeTestContext();
      const r = await createMission(ctx, { name: 'Op Iron' });
      if (!r.ok) throw new Error('setup');
      const { unmount } = await renderWithProviders(<MapScreen missionId={r.value.id} />, ctx);
      await screen.findByTestId('map-view');
      const props = mapboxMock().__props.MapView.main as { onCameraChanged: (s: unknown) => void };
      await act(async () => props.onCameraChanged(state(true)));
      await act(async () => {
        await new Promise((resolve) => requestAnimationFrame(() => resolve(null)));
      });
      expect(useInteraction.getState().cameraZoom).toBe(11);
      await act(async () => listeners.forEach((l) => l('background')));
      await waitFor(async () =>
        expect(await getMissionCamera(ctx.db, r.value.id)).toEqual({ center: { lat: 38.9, lon: -77 }, zoom: 11, bearing: 10 }),
      );
      spy.mockImplementation(() => ({ remove: jest.fn() }));
      await unmount();
    });
  });

  it('selects the new point in Edit Point after Add, without a second draft on top', async () => {
    const ctx = makeTestContext();
    const r = await createMission(ctx, { name: 'Op Iron' });
    if (!r.ok) throw new Error('setup');
    await renderWithProviders(<MapScreen missionId={r.value.id} />, ctx);
    await fireEvent.press(await screen.findByLabelText('UNIT'));
    await fireEvent.press(screen.getByLabelText('Add at center'));
    await screen.findByDisplayValue('HOS-1');
    await fireEvent.press(screen.getByLabelText('Add'));
    expect(await screen.findByLabelText('Edit')).toBeTruthy();
    const itemId = useDraft.getState().itemId;
    expect(useDraft.getState()).toMatchObject({ mode: 'edit', locked: true });
    await waitFor(() => expect(mapboxMock().__props.SymbolLayer['points-symbols'].filter).toEqual(hiddenFilter([itemId!])));
  });

  it('Map button: the next map tap moves the draft there and the map follows', async () => {
    const ctx = makeTestContext();
    const r = await createMission(ctx, { name: 'Op Iron' });
    if (!r.ok) throw new Error('setup');
    await renderWithProviders(<MapScreen missionId={r.value.id} />, ctx);
    await fireEvent.press(await screen.findByLabelText('UNIT'));
    await fireEvent.press(screen.getByLabelText('Add at center'));
    await screen.findByDisplayValue('HOS-1');
    const tap = (lon: number, lat: number) =>
      act(async () => (mapboxMock().__props.MapView.main.onPress as (f: unknown) => void)({ type: 'Feature', geometry: { type: 'Point', coordinates: [lon, lat] }, properties: {} }));

    const before = useDraft.getState().coord;
    await tap(-77.2, 38.7);
    expect(useDraft.getState().coord).toEqual(before); // not picking: taps do nothing

    await fireEvent.press(screen.getByLabelText('Map'));
    mapboxMock().__camera.setCamera.mockClear();
    await tap(-77.1, 38.95);
    expect(useDraft.getState()).toMatchObject({ coord: { lat: 38.95, lon: -77.1 }, picking: false });
    expect(mapboxMock().__camera.setCamera).toHaveBeenCalledWith(expect.objectContaining({ centerCoordinate: [-77.1, 38.95] }));
  });

  it('Map button: tapping on an existing point places the draft there instead of opening it', async () => {
    const ctx = makeTestContext();
    const r = await createMission(ctx, { name: 'Op Iron' });
    if (!r.ok) throw new Error('setup');
    const p = await placePoint(ctx, { missionId: r.value.id, coord: { lat: 38.9, lon: -77 }, sidc: 'SHGPUCI--------', name: 'HOS-1' });
    if (!p.ok) throw new Error('setup');
    await renderWithProviders(<MapScreen missionId={r.value.id} />, ctx);
    await fireEvent.press(await screen.findByLabelText('UNIT'));
    await fireEvent.press(screen.getByLabelText('Add at center'));
    await screen.findByDisplayValue('HOS-2');
    await fireEvent.press(screen.getByLabelText('Map'));
    await act(async () =>
      (mapboxMock().__props.ShapeSource.points.onPress as (e: unknown) => void)({
        features: [{ properties: { id: p.value.id } }],
        coordinates: { latitude: 38.9001, longitude: -77.0001 },
        point: {},
      }),
    );
    expect(screen.getByRole('header')).toHaveTextContent('Add unit');
    expect(useDraft.getState()).toMatchObject({ mode: 'add', coord: { lat: 38.9001, lon: -77.0001 } });
  });

  it('toggles the Layers panel from the toolbar', async () => {
    const ctx = makeTestContext();
    const r = await createMission(ctx, { name: 'Op Iron' });
    if (!r.ok) throw new Error('setup');
    await renderWithProviders(<MapScreen missionId={r.value.id} />, ctx);
    await fireEvent.press(await screen.findByLabelText('LAYERS'));
    expect(await screen.findByRole('header')).toHaveTextContent('Layers');
    expect(screen.getByLabelText('LAYERS')).toBeSelected();
    await fireEvent.press(screen.getByLabelText('LAYERS'));
    expect(screen.queryByTestId('menu-panel')).toBeNull();
  });

  it('has no TEAM tool on a mission that is not shared', async () => {
    const ctx = makeTestContext();
    const r = await createMission(ctx, { name: 'Op Iron' });
    if (!r.ok) throw new Error('setup');
    await renderWithProviders(<MapScreen missionId={r.value.id} />, ctx);
    await screen.findByLabelText('LAYERS');
    expect(screen.queryByLabelText('TEAM')).toBeNull();
  });

  it('has TEAM on a shared mission, and closes Team and drops TEAM once the mission stops being shared', async () => {
    const ctx = makeTestContext();
    const r = await createMission(ctx, { name: 'Op Iron' });
    if (!r.ok) throw new Error('setup');
    const me: roles.Member = {
      publicId: 'me', callsign: 'ME-SIX', firstName: '', lastName: '', rank: '', missionCallsign: '', missionRank: '', missionRole: '', missionLeader: false, callsignNote: '', isOwner: false, joinedAt: '2026-01-01',
    };
    const access = new BehaviorSubject<roles.MissionAccess>({ role: 'member', canInvite: false, members: [me], joinedAt: '2026-01-01' });
    const spy = jest.spyOn(roles, 'observeMissionAccess').mockImplementation(() => access);
    try {
      await renderWithProviders(<MapScreen missionId={r.value.id} />, ctx);
      await fireEvent.press(await screen.findByLabelText('TEAM'));
      expect(await screen.findByRole('header')).toHaveTextContent(/^Team/);
      expect(screen.getByLabelText('TEAM')).toBeSelected();
      // Left (or removed, or unshared): there is no team to show.
      await act(async () => access.next({ role: 'local', canInvite: false, members: [], joinedAt: null }));
      await waitFor(() => expect(screen.queryByTestId('menu-panel')).toBeNull());
      expect(useMenu.getState().stack).toEqual([]);
      expect(screen.queryByLabelText('TEAM')).toBeNull();
      expect(screen.getByLabelText('LAYERS')).toBeTruthy();
    } finally {
      spy.mockRestore();
    }
  });

  it('dots TEAM while join requests wait on this mission, and not for another mission\'s', async () => {
    const ctx = makeTestContext();
    const r = await createMission(ctx, { name: 'Op Iron' });
    if (!r.ok) throw new Error('setup');
    const me: roles.Member = {
      publicId: 'me', callsign: 'ME-SIX', firstName: '', lastName: '', rank: '', missionCallsign: '', missionRank: '', missionRole: '', missionLeader: false, callsignNote: '', isOwner: true, joinedAt: '2026-01-01',
    };
    const spy = jest.spyOn(roles, 'observeMissionAccess').mockImplementation(() => new BehaviorSubject<roles.MissionAccess>({ role: 'owner', canInvite: true, members: [me], joinedAt: '2026-01-01' }));
    try {
      useInvitesStore.setState({ waiting: { other: 4 } });
      await renderWithProviders(<MapScreen missionId={r.value.id} />, ctx);
      await screen.findByLabelText('TEAM');
      expect(screen.queryByTestId('team-dot')).toBeNull();
      await act(async () => useInvitesStore.setState({ waiting: { [r.value.id]: 1 } }));
      expect(await screen.findByTestId('team-dot')).toBeTruthy();
      expect(screen.getByLabelText('TEAM, requests waiting')).toBeTruthy();
    } finally {
      spy.mockRestore();
      useInvitesStore.setState({ waiting: {} });
    }
  });

  it('keeps LAYERS lit while an item opened from Layers is shown; pressing it closes both', async () => {
    const ctx = makeTestContext();
    const r = await createMission(ctx, { name: 'Op Iron' });
    if (!r.ok) throw new Error('setup');
    const p = await placePoint(ctx, { missionId: r.value.id, coord: { lat: 38.9, lon: -77 }, sidc: 'SHGPUCI--------', name: 'HOS-1' });
    if (!p.ok) throw new Error('setup');
    await renderWithProviders(<MapScreen missionId={r.value.id} />, ctx);
    await fireEvent.press(await screen.findByLabelText('LAYERS'));
    await fireEvent.press(await screen.findByLabelText('HOS-1'));
    await screen.findByLabelText('Edit');
    expect(screen.getByLabelText('LAYERS')).toBeSelected();
    await fireEvent.press(screen.getByLabelText('LAYERS'));
    expect(useMenu.getState().stack).toEqual([]);
  });

  it('LABELS turns the map labels off and on, independent of the menus', async () => {
    const ctx = makeTestContext();
    const r = await createMission(ctx, { name: 'Op Iron' });
    if (!r.ok) throw new Error('setup');
    await renderWithProviders(<MapScreen missionId={r.value.id} />, ctx);
    expect(await screen.findByLabelText('LABELS')).toBeSelected();
    await fireEvent.press(screen.getByLabelText('LABELS'));
    expect(useSettings.getState().showMapLabels).toBe(false);
    expect(screen.getByLabelText('LABELS')).not.toBeSelected();
    expect(mapboxMock().__props.SymbolLayer['points-labels'].style).toMatchObject({ visibility: 'none' });
    await fireEvent.press(screen.getByLabelText('LABELS'));
    expect(useSettings.getState().showMapLabels).toBe(true);
  });

  it('keeps both cards while a panel is open, and has no GPS toggle', async () => {
    const ctx = makeTestContext();
    const r = await createMission(ctx, { name: 'Op Iron' });
    if (!r.ok) throw new Error('setup');
    await renderWithProviders(<MapScreen missionId={r.value.id} />, ctx);
    expect(await screen.findByTestId('dock-self')).toBeTruthy();
    expect(screen.getByTestId('dock-center')).toBeTruthy();
    expect(screen.queryByLabelText('GPS')).toBeNull();
    await fireEvent.press(screen.getByLabelText('LAYERS'));
    expect(screen.getByLabelText('LAYERS')).toBeSelected();
    expect(screen.getByTestId('dock-self')).toBeTruthy();
    expect(screen.getByTestId('dock-center')).toBeTruthy();
  });

  it('UNIT shows the tap bar and no menu; a map tap opens Add unit at the tap', async () => {
    const ctx = makeTestContext();
    const r = await createMission(ctx, { name: 'Op Iron' });
    if (!r.ok) throw new Error('setup');
    await renderWithProviders(<MapScreen missionId={r.value.id} />, ctx);
    await fireEvent.press(await screen.findByLabelText('UNIT'));
    expect(screen.getByLabelText('UNIT')).toBeSelected();
    expect(screen.getByText('Tap map')).toBeTruthy();
    // The bar floats over the dock, which stays.
    expect(screen.getByTestId('bar-over-dock')).toContainElement(screen.getByTestId('place-bar'));
    expect(screen.getByTestId('readout-dock')).toBeTruthy();
    expect(screen.queryByTestId('menu-panel')).toBeNull();
    expect(useDraft.getState().mode).toBeNull();
    await act(async () =>
      (mapboxMock().__props.MapView.main.onPress as (f: unknown) => void)({ type: 'Feature', geometry: { type: 'Point', coordinates: [-77.1, 38.95] }, properties: {} }),
    );
    expect(await screen.findByRole('header')).toHaveTextContent('Add unit');
    expect(useDraft.getState()).toMatchObject({ mode: 'add', category: 'unit', coord: { lat: 38.95, lon: -77.1 } });
    expect(screen.queryByTestId('place-bar')).toBeNull();
    // The Add unit menu is open: the dock is back.
    expect(screen.getByTestId('dock-self')).toBeTruthy();
    expect(screen.getByTestId('dock-center')).toBeTruthy();
  });

  it('POINT: Add at center opens Add point at the crosshair; switching from UNIT changes the bar', async () => {
    const ctx = makeTestContext();
    const r = await createMission(ctx, { name: 'Op Iron' });
    if (!r.ok) throw new Error('setup');
    await renderWithProviders(<MapScreen missionId={r.value.id} />, ctx);
    await fireEvent.press(await screen.findByLabelText('UNIT'));
    await fireEvent.press(screen.getByLabelText('POINT'));
    expect(screen.getByLabelText('POINT')).toBeSelected();
    await fireEvent.press(screen.getByLabelText('Add at center'));
    expect(await screen.findByRole('header')).toHaveTextContent('Add point');
    expect(useDraft.getState()).toMatchObject({ mode: 'add', category: 'point', coord: useInteraction.getState().cameraCenter, coordSource: 'crosshair' });
  });

  it('a tap on an existing symbol while placing adds there instead of opening the item', async () => {
    const ctx = makeTestContext();
    const r = await createMission(ctx, { name: 'Op Iron' });
    if (!r.ok) throw new Error('setup');
    const p = await placePoint(ctx, { missionId: r.value.id, coord: { lat: 38.9, lon: -77 }, sidc: 'SHGPUCI--------', name: 'HOS-1' });
    if (!p.ok) throw new Error('setup');
    await renderWithProviders(<MapScreen missionId={r.value.id} />, ctx);
    await fireEvent.press(await screen.findByLabelText('POINT'));
    await act(async () =>
      (mapboxMock().__props.ShapeSource.points.onPress as (e: unknown) => void)({
        features: [{ properties: { id: p.value.id } }],
        coordinates: { latitude: 38.9001, longitude: -77.0001 },
        point: {},
      }),
    );
    expect(await screen.findByRole('header')).toHaveTextContent('Add point');
    expect(useDraft.getState()).toMatchObject({ mode: 'add', coord: { lat: 38.9001, lon: -77.0001 } });
  });

  it('tapping a point opens Point; long-press while viewing it starts a hostile Add unit, not a point', async () => {
    const ctx = makeTestContext();
    const r = await createMission(ctx, { name: 'Op Iron' });
    if (!r.ok) throw new Error('setup');
    const p = await placePoint(ctx, { missionId: r.value.id, coord: { lat: 38.9, lon: -77 }, sidc: 'GFGPGPPK------X', name: 'CP-1' });
    if (!p.ok) throw new Error('setup');
    await renderWithProviders(<MapScreen missionId={r.value.id} />, ctx);
    await screen.findByTestId('map-view');
    await act(async () =>
      (mapboxMock().__props.ShapeSource.points.onPress as (e: unknown) => void)({
        features: [{ properties: { id: p.value.id, sidc: 'GFGPGPPK------X' } }],
        coordinates: { latitude: 38.9, longitude: -77 },
        point: {},
      }),
    );
    expect(await screen.findByLabelText('Edit')).toBeTruthy();
    expect(useMenu.getState().stack).toEqual([{ id: 'point.edit', params: { itemId: p.value.id } }]);
    await act(async () =>
      (mapboxMock().__props.MapView.main.onLongPress as (f: unknown) => void)({ type: 'Feature', geometry: { type: 'Point', coordinates: [-77.1, 38.95] }, properties: {} }),
    );
    expect(await screen.findByRole('header')).toHaveTextContent('Add unit');
    expect(useDraft.getState()).toMatchObject({ category: 'unit', affiliation: 'hostile', coord: { lat: 38.95, lon: -77.1 } });
  });

  it('long-press does nothing when the long-press setting is off', async () => {
    useSettings.setState({ longPressAddUnit: false });
    const ctx = makeTestContext();
    const r = await createMission(ctx, { name: 'Op Iron' });
    if (!r.ok) throw new Error('setup');
    await renderWithProviders(<MapScreen missionId={r.value.id} />, ctx);
    await act(async () =>
      (mapboxMock().__props.MapView.main.onLongPress as (f: unknown) => void)({ type: 'Feature', geometry: { type: 'Point', coordinates: [-77.1, 38.95] }, properties: {} }),
    );
    expect(useMenu.getState().stack).toEqual([]);
  });

  it('long-press during Add point starts a hostile Add unit instead of moving the point', async () => {
    const ctx = makeTestContext();
    const r = await createMission(ctx, { name: 'Op Iron' });
    if (!r.ok) throw new Error('setup');
    await renderWithProviders(<MapScreen missionId={r.value.id} />, ctx);
    await fireEvent.press(await screen.findByLabelText('POINT'));
    await fireEvent.press(screen.getByLabelText('Add at center'));
    expect(await screen.findByRole('header')).toHaveTextContent('Add point');
    await act(async () =>
      (mapboxMock().__props.MapView.main.onLongPress as (f: unknown) => void)({ type: 'Feature', geometry: { type: 'Point', coordinates: [-77.1, 38.95] }, properties: {} }),
    );
    expect(await screen.findByRole('header')).toHaveTextContent('Add unit');
    expect(useDraft.getState()).toMatchObject({ category: 'unit', affiliation: 'hostile', coord: { lat: 38.95, lon: -77.1 } });
  });

  it('long-press adds a hostile, unspecified unit even after a friendly armor unit was started from the toolbar', async () => {
    const ctx = makeTestContext();
    const r = await createMission(ctx, { name: 'Op Iron' });
    if (!r.ok) throw new Error('setup');
    await renderWithProviders(<MapScreen missionId={r.value.id} />, ctx);
    await fireEvent.press(await screen.findByLabelText('UNIT'));
    await fireEvent.press(screen.getByLabelText('Add at center'));
    await fireEvent.press(await screen.findByLabelText('Friendly'));
    await fireEvent.press(screen.getByLabelText('Unit type: Unspecified'));
    await fireEvent.press(screen.getByText('Armor'));
    await fireEvent.press(screen.getByText('Cancel'));
    await act(async () =>
      (mapboxMock().__props.MapView.main.onLongPress as (f: unknown) => void)({ type: 'Feature', geometry: { type: 'Point', coordinates: [-77.1, 38.95] }, properties: {} }),
    );
    expect(await screen.findByRole('header')).toHaveTextContent('Add unit');
    expect(screen.getByLabelText('Hostile')).toBeSelected();
    expect(screen.getByLabelText('Unit type: Unspecified')).toBeTruthy();
    expect(useDraft.getState()).toMatchObject({ affiliation: 'hostile', unitType: 'unspecified' });
  });

  it('ends placing with Cancel, a second UNIT tap, or another tool, and UNIT closes an open Add unit', async () => {
    const ctx = makeTestContext();
    const r = await createMission(ctx, { name: 'Op Iron' });
    if (!r.ok) throw new Error('setup');
    await renderWithProviders(<MapScreen missionId={r.value.id} />, ctx);
    await fireEvent.press(await screen.findByLabelText('UNIT'));
    await fireEvent.press(screen.getByLabelText('Cancel'));
    expect(screen.queryByTestId('place-bar')).toBeNull();
    expect(screen.getByLabelText('UNIT')).not.toBeSelected();

    await fireEvent.press(screen.getByLabelText('UNIT'));
    await fireEvent.press(screen.getByLabelText('UNIT'));
    expect(screen.queryByTestId('place-bar')).toBeNull();

    await fireEvent.press(screen.getByLabelText('UNIT'));
    await fireEvent.press(screen.getByLabelText('MEASURE'));
    expect(screen.queryByTestId('place-bar')).toBeNull();
    await fireEvent.press(screen.getByLabelText('UNIT'));
    expect(useMeasure.getState().active).toBe(false);
    await fireEvent.press(screen.getByLabelText('LAYERS'));
    expect(screen.queryByTestId('place-bar')).toBeNull();

    await fireEvent.press(screen.getByLabelText('UNIT'));
    await fireEvent.press(screen.getByLabelText('Add at center'));
    expect(await screen.findByRole('header')).toHaveTextContent('Add unit');
    expect(screen.getByLabelText('UNIT')).toBeSelected();
    await fireEvent.press(screen.getByLabelText('UNIT'));
    expect(screen.queryByTestId('menu-panel')).toBeNull();
    expect(screen.queryByTestId('place-bar')).toBeNull();
  });

  it('long-press opens Add unit there, and a second long-press moves the draft and the map', async () => {
    const ctx = makeTestContext();
    const r = await createMission(ctx, { name: 'Op Iron' });
    if (!r.ok) throw new Error('setup');
    await renderWithProviders(<MapScreen missionId={r.value.id} />, ctx);
    await screen.findByTestId('map-view');
    const longPress = (lon: number, lat: number) =>
      act(async () =>
        (mapboxMock().__props.MapView.main.onLongPress as (f: unknown) => void)({
          type: 'Feature',
          geometry: { type: 'Point', coordinates: [lon, lat] },
          properties: {},
        }),
      );

    await longPress(-77.03, 38.9);
    expect(await screen.findByRole('header')).toHaveTextContent('Add unit');
    expect(Haptics.impactAsync).toHaveBeenCalledWith(Haptics.ImpactFeedbackStyle.Medium);
    expect(useDraft.getState().coord).toEqual({ lat: 38.9, lon: -77.03 });
    await fireEvent.changeText(screen.getByLabelText('Name'), 'OBJ IRON');

    mapboxMock().__camera.setCamera.mockClear();
    await longPress(-77.1, 38.95);
    expect(useDraft.getState()).toMatchObject({ coord: { lat: 38.95, lon: -77.1 }, name: 'OBJ IRON' });
    expect(mapboxMock().__camera.setCamera).toHaveBeenCalledWith(expect.objectContaining({ centerCoordinate: [-77.1, 38.95] }));
  });

  it('opens Edit Point when a point is tapped', async () => {
    const ctx = makeTestContext();
    const r = await createMission(ctx, { name: 'Op Iron' });
    if (!r.ok) throw new Error('setup');
    const p = await placePoint(ctx, { missionId: r.value.id, coord: { lat: 38.9, lon: -77 }, sidc: 'SHGPUCI--------', name: 'HOS-1' });
    if (!p.ok) throw new Error('setup');
    await renderWithProviders(<MapScreen missionId={r.value.id} />, ctx);
    await screen.findByTestId('map-view');
    await act(async () =>
      (mapboxMock().__props.ShapeSource.points.onPress as (e: unknown) => void)({ features: [{ properties: { id: p.value.id } }], coordinates: {}, point: {} }),
    );
    expect(await screen.findByTestId('item-title')).toHaveAccessibleName(/^HOS-1, Hostile/);
    expect(screen.getByRole('header')).toHaveTextContent('Unit');
    expect(await screen.findByLabelText('Edit')).toBeTruthy();
    expect(screen.queryByLabelText('Name')).toBeNull();
  });

  it('a tap on a blank spot clears the selection, but never while editing or with another menu open', async () => {
    const ctx = makeTestContext();
    const r = await createMission(ctx, { name: 'Op Iron' });
    if (!r.ok) throw new Error('setup');
    const p = await placePoint(ctx, { missionId: r.value.id, coord: { lat: 38.9, lon: -77 }, sidc: 'SHGPUCI--------', name: 'HOS-1' });
    if (!p.ok) throw new Error('setup');
    await renderWithProviders(<MapScreen missionId={r.value.id} />, ctx);
    await screen.findByTestId('map-view');
    // The tap handler looks the item up in the loaded items, so wait for them.
    await waitFor(() => expect((mapboxMock().__props.ShapeSource.points.shape as { features: unknown[] }).features).toHaveLength(1));
    const tapItem = () =>
      act(async () =>
        (mapboxMock().__props.ShapeSource.points.onPress as (e: unknown) => void)({ features: [{ properties: { id: p.value.id } }], coordinates: {}, point: {} }),
      );
    const tapBlank = () =>
      act(async () =>
        (mapboxMock().__props.MapView.main.onPress as (f: unknown) => void)({ type: 'Feature', geometry: { type: 'Point', coordinates: [-77.2, 38.7] }, properties: {} }),
      );

    // The clock pinned: how long the steps take (a loaded machine) must not decide what counts as the same touch.
    const t0 = Date.now();
    const now = jest.spyOn(Date, 'now').mockReturnValue(t0);
    await tapItem();
    await screen.findByLabelText('Edit');
    // Mapbox delivers a symbol tap only to its source; a blank tap right after it is the same touch on some builds.
    now.mockReturnValue(t0 + 100);
    await tapBlank();
    expect(screen.getByLabelText('Edit')).toBeTruthy();
    now.mockReturnValue(t0 + 1000);
    await tapBlank();
    expect(useMenu.getState().stack).toEqual([]);
    expect(useDraft.getState().mode).toBeNull();
    jest.restoreAllMocks();

    // Editing: a blank tap must not throw away the changes.
    await tapItem();
    // Edit works once the item's menu has read what it shows.
    await screen.findByTestId('item-title');
    await fireEvent.press(screen.getByLabelText('Edit'));
    jest.spyOn(Date, 'now').mockReturnValue(Date.now() + 1000);
    await tapBlank();
    expect(topMenu(useMenu.getState())?.id).toBe('unit.edit');
    jest.restoreAllMocks();

    // Another menu (Layers) is not a selection.
    await act(async () => useMenu.getState().openMenu('layers', {}));
    jest.spyOn(Date, 'now').mockReturnValue(Date.now() + 1000);
    await tapBlank();
    expect(topMenu(useMenu.getState())?.id).toBe('layers');
    jest.restoreAllMocks();
  });

  it('long-press while viewing a unit starts a new unit there', async () => {
    const ctx = makeTestContext();
    const r = await createMission(ctx, { name: 'Op Iron' });
    if (!r.ok) throw new Error('setup');
    const p = await placePoint(ctx, { missionId: r.value.id, coord: { lat: 38.9, lon: -77 }, sidc: 'SHGPUCI--------', name: 'HOS-1' });
    if (!p.ok) throw new Error('setup');
    await renderWithProviders(<MapScreen missionId={r.value.id} />, ctx);
    await screen.findByTestId('map-view');
    await act(async () =>
      (mapboxMock().__props.ShapeSource.points.onPress as (e: unknown) => void)({ features: [{ properties: { id: p.value.id } }], coordinates: {}, point: {} }),
    );
    await screen.findByLabelText('Edit');
    await act(async () =>
      (mapboxMock().__props.MapView.main.onLongPress as (f: unknown) => void)({ type: 'Feature', geometry: { type: 'Point', coordinates: [-77.1, 38.95] }, properties: {} }),
    );
    expect(await screen.findByRole('header')).toHaveTextContent('Add unit');
    expect(useDraft.getState()).toMatchObject({ mode: 'add', coord: { lat: 38.95, lon: -77.1 } });
  });

  it('LINE: map taps add points, a marker tap selects, long-press adds, and a unit tap adds a point there', async () => {
    const ctx = makeTestContext();
    const r = await createMission(ctx, { name: 'Op Iron' });
    if (!r.ok) throw new Error('setup');
    const u = await placePoint(ctx, { missionId: r.value.id, coord: { lat: 38.9, lon: -77 }, sidc: 'SHGPUCI--------', name: 'HOS-1' });
    if (!u.ok) throw new Error('setup');
    await renderWithProviders(<MapScreen missionId={r.value.id} />, ctx);
    await fireEvent.press(await screen.findByLabelText('LINE'));
    expect(await screen.findByRole('header')).toHaveTextContent('Add line');
    expect(screen.getByLabelText('LINE')).toBeSelected();
    const tap = (lon: number, lat: number) =>
      act(async () => (mapboxMock().__props.MapView.main.onPress as (f: unknown) => void)({ type: 'Feature', geometry: { type: 'Point', coordinates: [lon, lat] }, properties: {} }));
    await tap(-77.01, 38.91);
    await tap(-77.02, 38.92);
    expect(useDraft.getState().vertices).toEqual([{ lat: 38.91, lon: -77.01 }, { lat: 38.92, lon: -77.02 }]);
    await act(async () =>
      (mapboxMock().__props.ShapeSource['draft-line'].onPress as (e: unknown) => void)({ features: [{ properties: { role: 'vertex', index: 0 } }], coordinates: {}, point: {} }),
    );
    expect(useDraft.getState().selectedVertex).toBe(0);
    await act(async () => useDraft.getState().selectVertex(0));
    await act(async () =>
      (mapboxMock().__props.MapView.main.onLongPress as (f: unknown) => void)({ type: 'Feature', geometry: { type: 'Point', coordinates: [-77.03, 38.93] }, properties: {} }),
    );
    expect(useDraft.getState().vertices).toHaveLength(3);
    await act(async () =>
      (mapboxMock().__props.ShapeSource.points.onPress as (e: unknown) => void)({ features: [{ properties: { id: u.value.id, sidc: 'SHGPUCI--------' } }], coordinates: { latitude: 38.9, longitude: -77 }, point: {} }),
    );
    expect(useDraft.getState().vertices).toHaveLength(4);
    expect(screen.getByRole('header')).toHaveTextContent('Add line');
  });

  it('POLYGON: taps add points, a unit tap adds a point, Circle takes center then edge, and a saved fill is not tappable', async () => {
    const ctx = makeTestContext();
    const r = await createMission(ctx, { name: 'Op Iron' });
    if (!r.ok) throw new Error('setup');
    const u = await placePoint(ctx, { missionId: r.value.id, coord: { lat: 38.95, lon: -77 }, sidc: 'SHGPUCI--------', name: 'HOS-1' });
    const saved = await placePolygon(ctx, { missionId: r.value.id, polygonType: 'objective', name: 'IRON', shape: { kind: 'points', points: [{ lat: 39, lon: -77 }, { lat: 39.01, lon: -77 }, { lat: 39, lon: -76.99 }] } });
    if (!u.ok || !saved.ok) throw new Error('setup');
    await renderWithProviders(<MapScreen missionId={r.value.id} />, ctx);
    await waitFor(() => expect(mapboxMock().__props.ShapeSource['polygon-fills']).toBeDefined());
    expect(mapboxMock().__props.ShapeSource['polygon-fills'].onPress).toBeUndefined();
    await fireEvent.press(await screen.findByLabelText('POLYGON'));
    expect(await screen.findByRole('header')).toHaveTextContent('Add polygon');
    expect(screen.getByLabelText('POLYGON')).toBeSelected();
    const tap = (lon: number, lat: number) =>
      act(async () => (mapboxMock().__props.MapView.main.onPress as (f: unknown) => void)({ type: 'Feature', geometry: { type: 'Point', coordinates: [lon, lat] }, properties: {} }));
    await tap(-77.01, 38.91);
    await tap(-77.02, 38.92);
    await act(async () =>
      (mapboxMock().__props.ShapeSource.points.onPress as (e: unknown) => void)({
        features: [{ properties: { id: u.value.id, sidc: 'SHGPUCI--------' } }],
        coordinates: { latitude: 38.95, longitude: -77 },
        point: {},
      }),
    );
    expect(useDraft.getState().vertices).toHaveLength(3);
    expect(screen.getByRole('header')).toHaveTextContent('Add polygon');
    await fireEvent.press(screen.getByLabelText('Circle'));
    await tap(-77, 38.9);
    expect(useDraft.getState().coord).toEqual({ lat: 38.9, lon: -77 });
    await tap(-77, 38.9045);
    expect(useDraft.getState().circleRadiusM).toBeCloseTo(500, -1);
  });

  it.each([
    ['LINE', 'draft-line'],
    ['POLYGON', 'draft-polygon'],
  ])('%s: tapping a point on the map gives a light tap, selecting or unselecting it; none while locked', async (tool, source) => {
    const ctx = makeTestContext();
    const r = await createMission(ctx, { name: 'Op Iron' });
    if (!r.ok) throw new Error('setup');
    await renderWithProviders(<MapScreen missionId={r.value.id} />, ctx);
    await fireEvent.press(await screen.findByLabelText(tool));
    const tap = (lon: number, lat: number) =>
      act(async () => (mapboxMock().__props.MapView.main.onPress as (f: unknown) => void)({ type: 'Feature', geometry: { type: 'Point', coordinates: [lon, lat] }, properties: {} }));
    await tap(-77.01, 38.91);
    await tap(-77.02, 38.92);
    await tap(-77.03, 38.91);
    const pressVertex = () =>
      act(async () => (mapboxMock().__props.ShapeSource[source].onPress as (e: unknown) => void)({ features: [{ properties: { role: 'vertex', index: 1 } }], coordinates: {}, point: {} }));
    jest.mocked(Haptics.impactAsync).mockClear();
    await pressVertex();
    expect(useDraft.getState().selectedVertex).toBe(1);
    expect(Haptics.impactAsync).toHaveBeenCalledTimes(1);
    expect(Haptics.impactAsync).toHaveBeenCalledWith(Haptics.ImpactFeedbackStyle.Light);
    await pressVertex();
    expect(useDraft.getState().selectedVertex).toBeNull();
    expect(Haptics.impactAsync).toHaveBeenCalledTimes(2);
    // Locked: the tap does nothing, so nothing is felt.
    await act(async () => useDraft.setState({ locked: true }));
    await pressVertex();
    expect(Haptics.impactAsync).toHaveBeenCalledTimes(2);
  });

  it('POLYGON circle: the Map button moves the center instead of setting the edge', async () => {
    const ctx = makeTestContext();
    const r = await createMission(ctx, { name: 'Op Iron' });
    if (!r.ok) throw new Error('setup');
    await renderWithProviders(<MapScreen missionId={r.value.id} />, ctx);
    await fireEvent.press(await screen.findByLabelText('POLYGON'));
    await fireEvent.press(await screen.findByLabelText('Circle'));
    const tap = (lon: number, lat: number) =>
      act(async () => (mapboxMock().__props.MapView.main.onPress as (f: unknown) => void)({ type: 'Feature', geometry: { type: 'Point', coordinates: [lon, lat] }, properties: {} }));
    mapboxMock().__camera.setCamera.mockClear();
    await tap(-77, 38.9);
    // Drawing taps never move the map (the edge the user aims at must stay put).
    expect(mapboxMock().__camera.setCamera.mock.calls.some((c) => (c[0] as { centerCoordinate?: number[] }).centerCoordinate)).toBe(false);
    await tap(-77, 38.9045);
    await fireEvent.press(screen.getByLabelText('Map'));
    await tap(-77.01, 38.95);
    expect(useDraft.getState().coord).toEqual({ lat: 38.95, lon: -77.01 });
    expect(useDraft.getState().circleRadiusM).toBeCloseTo(500, -1);
  });

  describe('quick plot', () => {
    async function openMap() {
      const ctx = makeTestContext();
      const r = await createMission(ctx, { name: 'Op Iron' });
      if (!r.ok) throw new Error('setup');
      await renderWithProviders(<MapScreen missionId={r.value.id} />, ctx);
      await screen.findByTestId('map-view');
      await act(async () => useInteraction.getState().setCamera({ center: { lat: 38.9, lon: -77 }, zoom: 14, bearing: 0 }));
    }
    const plotGrid = async (p: { lat: number; lon: number }) => {
      const g = mgrsFieldsFor(p);
      await fireEvent.changeText(screen.getByLabelText('Easting'), g.easting);
      await fireEvent.changeText(screen.getByLabelText('Northing'), g.northing);
      await fireEvent.press(screen.getByLabelText('Plot'));
    };

    it('PLOT closes a menu, plots a temporary point, moves the map, and Save, then Point, opens Add point there', async () => {
      await openMap();
      await fireEvent.press(screen.getByLabelText('LAYERS'));
      await fireEvent.press(screen.getByLabelText('PLOT'));
      expect(useMenu.getState().stack).toEqual([]);
      expect(screen.getByTestId('quick-plot-entry')).toBeTruthy();
      expect(screen.getByLabelText('PLOT')).toBeSelected();
      mapboxMock().__camera.setCamera.mockClear();
      await plotGrid({ lat: 38.91, lon: -77 });
      expect(screen.queryByTestId('quick-plot-entry')).toBeNull();
      expect(screen.getByTestId('quick-plot-card')).toBeTruthy();
      // Portrait: the dock keeps the center grid under the card, which floats over it in the controls' bar slot, so the
      // zoom buttons stack above it.
      expect(screen.getByTestId('dock-center')).toBeTruthy();
      expect(within(screen.getByTestId('bar-over-dock')).getByTestId('quick-plot-card')).toBeTruthy();
      expect(screen.getByLabelText('Zoom in')).toBeTruthy();
      const temp = useQuickPlot.getState().temp!;
      const moved = mapboxMock().__camera.setCamera.mock.calls.map((c) => (c[0] as { centerCoordinate?: number[] }).centerCoordinate);
      expect(moved).toContainEqual([temp.lon, temp.lat]);
      await fireEvent.press(screen.getByLabelText('Save'));
      await fireEvent.press(screen.getByLabelText('Point'));
      await waitFor(() => expect(useMenu.getState().stack).toEqual([{ id: 'point.add', params: { at: temp } }]));
      expect(useDraft.getState().coord).toEqual(temp);
      expect(screen.queryByTestId('quick-plot-card')).toBeNull();
    });

    it('the plotted card stays on a map tap, and MEASURE closes the entry box', async () => {
      await openMap();
      const tapMap = () =>
        act(async () =>
          (mapboxMock().__props.MapView.main.onPress as (f: unknown) => void)({ type: 'Feature', geometry: { type: 'Point', coordinates: [-77, 38.9] }, properties: {} }),
        );
      await fireEvent.press(screen.getByLabelText('PLOT'));
      await plotGrid({ lat: 38.91, lon: -77 });
      await tapMap();
      expect(screen.getByTestId('quick-plot-card')).toBeTruthy();
      // PLOT ends the plotted point, and again opens a fresh box.
      await fireEvent.press(screen.getByLabelText('PLOT'));
      await fireEvent.press(screen.getByLabelText('PLOT'));
      expect(screen.getByTestId('quick-plot-entry')).toBeTruthy();
      await fireEvent.press(screen.getByLabelText('MEASURE'));
      expect(screen.queryByTestId('quick-plot-entry')).toBeNull();
    });

    it('stays open on a map tap while entering (only Cancel closes it), and ends when Layers opens or MEASURE starts', async () => {
      await openMap();
      await fireEvent.press(screen.getByLabelText('PLOT'));
      await fireEvent.changeText(screen.getByLabelText('Easting'), '123');
      await act(async () =>
        (mapboxMock().__props.MapView.main.onPress as (f: unknown) => void)({ type: 'Feature', geometry: { type: 'Point', coordinates: [-77, 38.9] }, properties: {} }),
      );
      expect(screen.getByTestId('quick-plot-entry')).toBeTruthy();
      expect(screen.getByLabelText('Easting')).toHaveDisplayValue('123');
      await fireEvent.press(screen.getByLabelText('Cancel'));
      expect(screen.queryByTestId('quick-plot-entry')).toBeNull();
      await fireEvent.press(screen.getByLabelText('PLOT'));
      await plotGrid({ lat: 38.91, lon: -77 });
      await fireEvent.press(screen.getByLabelText('LAYERS'));
      expect(useQuickPlot.getState().temp).toBeNull();
      await fireEvent.press(screen.getByLabelText('LAYERS'));
      await fireEvent.press(screen.getByLabelText('PLOT'));
      await plotGrid({ lat: 38.91, lon: -77 });
      await fireEvent.press(screen.getByLabelText('MEASURE'));
      expect(useQuickPlot.getState().temp).toBeNull();
      expect(screen.queryByTestId('quick-plot-card')).toBeNull();
    });
  });

  describe('measure', () => {
    const mapTap = (lon: number, lat: number) =>
      act(async () => (mapboxMock().__props.MapView.main.onPress as (f: unknown) => void)({ type: 'Feature', geometry: { type: 'Point', coordinates: [lon, lat] }, properties: {} }));

    async function openMap() {
      const ctx = makeTestContext();
      const r = await createMission(ctx, { name: 'Op Iron' });
      if (!r.ok) throw new Error('setup');
      const u = await placePoint(ctx, { missionId: r.value.id, coord: { lat: 38.95, lon: -77 }, sidc: 'SHGPUCI--------', name: 'HOS-1' });
      if (!u.ok) throw new Error('setup');
      await renderWithProviders(<MapScreen missionId={r.value.id} />, ctx);
      await screen.findByTestId('map-view');
      return { unitId: u.value.id };
    }

    it('MEASURE closes an open menu and toggles the card', async () => {
      await openMap();
      await fireEvent.press(screen.getByLabelText('LAYERS'));
      expect(await screen.findByText('Layers')).toBeTruthy();
      await fireEvent.press(screen.getByLabelText('MEASURE'));
      expect(useMenu.getState().stack).toEqual([]);
      expect(screen.getByTestId('measure-bar')).toBeTruthy();
      // In portrait the bar floats over the dock, which stays.
      expect(screen.getByTestId('bar-over-dock')).toContainElement(screen.getByTestId('measure-bar'));
      expect(screen.getByTestId('dock-self')).toBeTruthy();
      expect(screen.getByLabelText('MEASURE')).toBeSelected();
      await fireEvent.press(screen.getByLabelText('MEASURE'));
      expect(screen.queryByTestId('measure-bar')).toBeNull();
      expect(screen.getByTestId('dock-self')).toBeTruthy();
    });

    it('a map tap sets the start; a unit tap snaps the end without opening the unit; long-press does nothing', async () => {
      const { unitId } = await openMap();
      await fireEvent.press(screen.getByLabelText('MEASURE'));
      await mapTap(-77, 38.9);
      expect(useMeasure.getState().start).toEqual({ lat: 38.9, lon: -77 });
      await act(async () =>
        (mapboxMock().__props.ShapeSource.points.onPress as (e: unknown) => void)({
          features: [{ properties: { id: unitId, sidc: 'SHGPUCI--------' }, geometry: { type: 'Point', coordinates: [-77, 38.95] } }],
          coordinates: { latitude: 38.9502, longitude: -77.0003 },
          point: {},
        }),
      );
      expect(useMeasure.getState().end).toEqual({ lat: 38.95, lon: -77 });
      expect(useMenu.getState().stack).toEqual([]);
      await act(async () =>
        (mapboxMock().__props.MapView.main.onLongPress as (f: unknown) => void)({ type: 'Feature', geometry: { type: 'Point', coordinates: [-77.1, 38.8] }, properties: {} }),
      );
      expect(useMenu.getState().stack).toEqual([]);
      expect(useMeasure.getState().end).toEqual({ lat: 38.95, lon: -77 });
    });

    it('once both are set a map tap moves nothing; a tapped dot is moved by the next tap, then let go', async () => {
      await openMap();
      await fireEvent.press(screen.getByLabelText('MEASURE'));
      await mapTap(-77, 38.9);
      await mapTap(-77, 38.95);
      await mapTap(-77, 38.97);
      expect(useMeasure.getState()).toMatchObject({ start: { lat: 38.9, lon: -77 }, end: { lat: 38.95, lon: -77 } });
      await act(async () => (mapboxMock().__props.ShapeSource['measure-points'].onPress as (e: unknown) => void)({ features: [{ properties: { point: 'end' } }] }));
      expect(screen.getByTestId('measure-bar')).toHaveTextContent(/Set end/);
      await mapTap(-77, 38.97);
      expect(useMeasure.getState()).toMatchObject({ start: { lat: 38.9, lon: -77 }, end: { lat: 38.97, lon: -77 }, editing: null });
    });

    it('a tap on my marker snaps to my position, and opening a menu stops measuring', async () => {
      await openMap();
      await act(async () => usePresence.getState().setSelfPosition({ position: { lat: 38.9, lon: -77 }, accuracyM: 5, timestamp: 1 }));
      await fireEvent.press(screen.getByLabelText('MEASURE'));
      await act(async () => (mapboxMock().__props.ShapeSource.self.onPress as (e: unknown) => void)({ features: [{ properties: {} }], coordinates: { latitude: 38.9003, longitude: -77.0002 }, point: {} }));
      expect(useMeasure.getState().start).toEqual({ lat: 38.9, lon: -77 });
      await fireEvent.press(screen.getByLabelText('LAYERS'));
      expect(useMeasure.getState().active).toBe(false);
      expect(screen.queryByTestId('measure-bar')).toBeNull();
    });
  });

  describe('camera padding during panel moves', () => {
    type Stop = { centerCoordinate?: [number, number]; padding?: { paddingBottom: number; paddingLeft: number } };
    const calls = () => mapboxMock().__camera.setCamera.mock.calls.map((c) => c[0] as Stop);
    const fullyPadded = (stop: Stop) => (stop.padding?.paddingBottom ?? 0) + (stop.padding?.paddingLeft ?? 0) > 0;

    it('opening a line fits the camera to it, and a later panel move keeps that fit', async () => {
      const ctx = makeTestContext();
      const r = await createMission(ctx, { name: 'Op Iron' });
      if (!r.ok) throw new Error('setup');
      const l = await placeLine(ctx, { missionId: r.value.id, points: [{ lat: 38.9, lon: -77 }, { lat: 38.95, lon: -76.95 }], lineType: 'phase-line', name: 'RED' });
      if (!l.ok) throw new Error('setup');
      await renderWithProviders(<MapScreen missionId={r.value.id} />, ctx);
      await screen.findByTestId('map-view');
      await act(async () =>
        (mapboxMock().__props.ShapeSource.lines.onPress as (e: unknown) => void)({ features: [{ properties: { id: l.value.id } }], coordinates: { latitude: 38.92, longitude: -76.98 }, point: {} }),
      );
      expect(await screen.findByTestId('line-title')).toBeTruthy();
      type FitStop = { bounds?: unknown; centerCoordinate?: [number, number]; zoomLevel?: number; padding?: { paddingBottom: number } };
      const all = () => mapboxMock().__camera.setCamera.mock.calls.map((c) => c[0] as FitStop);
      const isFit = (s: FitStop | undefined) => !!s?.zoomLevel && !!s.centerCoordinate && Math.abs(s.centerCoordinate[0] + 76.975) < 1e-6;
      await waitFor(() => expect(all().some(isFit)).toBe(true));
      mapboxMock().__camera.setCamera.mockClear();
      await act(async () => useMenu.getState().setPanelFrame({ side: 'bottom', size: 380 }));
      // Re-issued with the new panel padding, as a padded center + zoom (never Mapbox \`bounds\`, which drops
      // the padding and puts the camera center — and Move to center — behind the panel).
      const last = all().at(-1);
      expect(isFit(last)).toBe(true);
      expect(last?.padding?.paddingBottom).toBe(useMenu.getState().panelFrame?.size);
      expect(last?.padding?.paddingBottom).toBeGreaterThan(0);
      expect(all().some((s) => s.bounds)).toBe(false);
    });

    it('a light haptic confirms tapping a point', async () => {
      const ctx = makeTestContext();
      const r = await createMission(ctx, { name: 'Op Iron' });
      if (!r.ok) throw new Error('setup');
      const p = await placePoint(ctx, { missionId: r.value.id, coord: { lat: 38.9, lon: -77 }, sidc: 'SHGPUCI--------', name: 'HOS-1' });
      if (!p.ok) throw new Error('setup');
      await renderWithProviders(<MapScreen missionId={r.value.id} />, ctx);
      await screen.findByTestId('map-view');
      await act(async () =>
        (mapboxMock().__props.ShapeSource.points.onPress as (e: unknown) => void)({ features: [{ properties: { id: p.value.id } }], coordinates: {}, point: {} }),
      );
      expect(Haptics.impactAsync).toHaveBeenCalledWith(Haptics.ImpactFeedbackStyle.Light);
    });

    it('tapping a point keeps every camera move fully padded and ends on the item', async () => {
      const ctx = makeTestContext();
      const r = await createMission(ctx, { name: 'Op Iron' });
      if (!r.ok) throw new Error('setup');
      const p = await placePoint(ctx, { missionId: r.value.id, coord: { lat: 38.9, lon: -77 }, sidc: 'SHGPUCI--------', name: 'HOS-1' });
      if (!p.ok) throw new Error('setup');
      await renderWithProviders(<MapScreen missionId={r.value.id} />, ctx);
      await screen.findByTestId('map-view');
      mapboxMock().__camera.setCamera.mockClear();

      await act(async () =>
        (mapboxMock().__props.ShapeSource.points.onPress as (e: unknown) => void)({ features: [{ properties: { id: p.value.id } }], coordinates: {}, point: {} }),
      );
      expect(await screen.findByLabelText('Edit')).toBeTruthy();
      // The sheet opens (and pads the camera) once its content is measured.
      await waitFor(() => expect(calls().at(-1)?.centerCoordinate).toEqual([-77, 38.9]));
      await waitFor(() => expect(fullyPadded(calls().at(-1) as Stop)).toBe(true));

      const opened = calls().findIndex(fullyPadded);
      expect(opened).toBeGreaterThanOrEqual(0);
      const afterOpen = calls().slice(opened);
      expect(afterOpen.every(fullyPadded)).toBe(true);
      expect(afterOpen.at(-1)?.centerCoordinate).toEqual([-77, 38.9]);
    });

    it('a long-press with no panel open ends on the press point with the panel padding', async () => {
      const ctx = makeTestContext();
      const r = await createMission(ctx, { name: 'Op Iron' });
      if (!r.ok) throw new Error('setup');
      await renderWithProviders(<MapScreen missionId={r.value.id} />, ctx);
      await screen.findByTestId('map-view');
      mapboxMock().__camera.setCamera.mockClear();

      await act(async () =>
        (mapboxMock().__props.MapView.main.onLongPress as (f: unknown) => void)({
          type: 'Feature',
          geometry: { type: 'Point', coordinates: [-77.03, 38.9] },
          properties: {},
        }),
      );
      expect(await screen.findByRole('header')).toHaveTextContent('Add unit');
      await waitFor(() => expect(fullyPadded(calls().at(-1) as Stop)).toBe(true));
      expect(calls().at(-1)?.centerCoordinate).toEqual([-77.03, 38.9]);
    });

    it('re-centers on the user when a panel opens while following', async () => {
      const ctx = makeTestContext();
      const r = await createMission(ctx, { name: 'Op Iron' });
      if (!r.ok) throw new Error('setup');
      await renderWithProviders(<MapScreen missionId={r.value.id} />, ctx);
      await screen.findByTestId('map-view');
      await act(async () => usePresence.getState().setSelfPosition({ position: { lat: 38.9, lon: -77 }, accuracyM: 5, timestamp: 1 }));
      await fireEvent.press(screen.getByLabelText('Recenter on me'));
      mapboxMock().__camera.setCamera.mockClear();

      await fireEvent.press(screen.getByLabelText('Menu'));
      await waitFor(() => expect(calls().some(fullyPadded)).toBe(true));
      expect(calls().at(-1)?.centerCoordinate).toEqual([-77, 38.9]);
      expect(fullyPadded(calls().at(-1) as Stop)).toBe(true);
      await act(async () => usePresence.setState(INITIAL_PRESENCE));
    });

    it('a late idle from an earlier move does not cut a draft move short', async () => {
      const ctx = makeTestContext();
      const r = await createMission(ctx, { name: 'Op Iron' });
      if (!r.ok) throw new Error('setup');
      await renderWithProviders(<MapScreen missionId={r.value.id} />, ctx);
      await screen.findByTestId('map-view');
      const longPress = (coordinates: [number, number]) =>
        act(async () =>
          (mapboxMock().__props.MapView.main.onLongPress as (f: unknown) => void)({ type: 'Feature', geometry: { type: 'Point', coordinates }, properties: {} }),
        );
      const idleAt = (center: [number, number]) =>
        act(async () => (mapboxMock().__props.MapView.main.onMapIdle as (s: unknown) => void)({ properties: { center, zoom: 12, heading: 0 }, gestures: { isGestureActive: false } }));
      await longPress([-77.03, 38.9]);
      await screen.findByRole('header');
      await longPress([-77.1, 38.95]);
      await idleAt([-77.03, 38.9]);
      mapboxMock().__camera.setCamera.mockClear();

      await act(async () => useMenu.getState().setPanelFrame({ side: 'bottom', size: 500 }));
      expect(calls().at(-1)?.centerCoordinate).toEqual([-77.1, 38.95]);

      await idleAt([-77.1, 38.95]);
      mapboxMock().__camera.setCamera.mockClear();
      await act(async () => useMenu.getState().setPanelFrame({ side: 'bottom', size: 420 }));
      expect(calls().at(-1)?.centerCoordinate).toBeUndefined();
    });
  });

  describe('OP mode', () => {
    const mapPress = (lon: number, lat: number) =>
      act(async () => (mapboxMock().__props.MapView.main.onPress as (f: unknown) => void)({ type: 'Feature', geometry: { type: 'Point', coordinates: [lon, lat] }, properties: {} }));
    const openMap = async () => {
      const ctx = makeTestContext();
      const r = await createMission(ctx, { name: 'Op Iron' });
      if (!r.ok) throw new Error('setup');
      await renderWithProviders(<MapScreen missionId={r.value.id} />, ctx);
      await screen.findByTestId('map-view');
      return { ctx, id: r.value.id };
    };
    const stakeOnMap = async () => {
      await fireEvent.press(screen.getByLabelText('OP'));
      await mapPress(-77.1, 38.95);
      mapboxMock().__camera.setCamera.mockClear();
    };

    it('in OP mode a long-press (a finger held to look around) never adds a unit', async () => {
      await openMap();
      await stakeOnMap();
      expect(useOp.getState().phase).toBe('on');
      await act(async () =>
        (mapboxMock().__props.MapView.main.onLongPress as (f: unknown) => void)({ type: 'Feature', geometry: { type: 'Point', coordinates: [-77.03, 38.9] }, properties: {} }),
      );
      expect(topMenu(useMenu.getState())).toBeNull();
      expect(Haptics.impactAsync).not.toHaveBeenCalledWith(Haptics.ImpactFeedbackStyle.Medium);
    });

    it('OP waits for a spot, and CTR stakes it at the crosshair, turning 3D on', async () => {
      await openMap();
      await act(async () => useInteraction.getState().setCamera({ center: { lat: 38.9, lon: -77 }, zoom: 14, bearing: 30 }));
      await fireEvent.press(screen.getByLabelText('OP'));
      expect(useOp.getState().phase).toBe('picking');
      expect(screen.getByTestId('place-bar')).toBeTruthy();
      expect(useSettings.getState().terrain3d).toBe(false);
      await fireEvent.press(screen.getByLabelText('Add at center'));
      expect(useOp.getState()).toMatchObject({ phase: 'on', at: { lat: 38.9, lon: -77 }, bearing: 30 });
      expect(useSettings.getState().terrain3d).toBe(true);
      await waitFor(() => expect(mapboxMock().__map._runNative).toHaveBeenCalledWith('setFreeCamera', expect.anything()));
    });

    it('a map tap stakes the OP there, without a haptic', async () => {
      await openMap();
      await fireEvent.press(screen.getByLabelText('OP'));
      await mapPress(-77.1, 38.95);
      expect(useOp.getState()).toMatchObject({ phase: 'on', at: { lat: 38.95, lon: -77.1 } });
      expect(Haptics.impactAsync).not.toHaveBeenCalled();
    });

    it('a unit tap stakes at the unit with a light haptic, a line tap at the tapped spot without one', async () => {
      const { ctx, id } = await openMap();
      const p = await placePoint(ctx, { missionId: id, coord: { lat: 38.9, lon: -77 }, sidc: 'SHGPUCI--------', name: 'HOS-1' });
      const l = await placeLine(ctx, { missionId: id, points: [{ lat: 38.9, lon: -77 }, { lat: 38.95, lon: -76.95 }], lineType: 'phase-line', name: 'RED' });
      if (!p.ok || !l.ok) throw new Error('setup');
      await waitFor(() => expect(mapboxMock().__props.ShapeSource.lines).toBeDefined());
      // A unit tap stakes at the stored coordinate, so wait for the items to load.
      await waitFor(() => expect((mapboxMock().__props.ShapeSource.points.shape as { features: unknown[] }).features).toHaveLength(1));
      await fireEvent.press(screen.getByLabelText('OP'));
      await act(async () =>
        (mapboxMock().__props.ShapeSource.points.onPress as (e: unknown) => void)({ features: [{ properties: { id: p.value.id, sidc: 'SHGPUCI--------' } }], coordinates: { latitude: 38.9003, longitude: -77.0002 }, point: {} }),
      );
      expect(useOp.getState()).toMatchObject({ phase: 'on', at: { lat: 38.9, lon: -77 } });
      expect(Haptics.impactAsync).toHaveBeenCalledWith(Haptics.ImpactFeedbackStyle.Light);
      useOp.setState(INITIAL_OP);
      jest.mocked(Haptics.impactAsync).mockClear();
      await fireEvent.press(screen.getByLabelText('OP'));
      await act(async () =>
        (mapboxMock().__props.ShapeSource.lines.onPress as (e: unknown) => void)({ features: [{ properties: { id: l.value.id } }], coordinates: { latitude: 38.92, longitude: -76.98 }, point: {} }),
      );
      expect(useOp.getState()).toMatchObject({ phase: 'on', at: { lat: 38.92, lon: -76.98 } });
      expect(Haptics.impactAsync).not.toHaveBeenCalled();
    });

    it('tapping my location stakes at me, with a light haptic', async () => {
      await openMap();
      await act(async () => usePresence.getState().setSelfPosition({ position: { lat: 38.9, lon: -77 }, accuracyM: 5, timestamp: 1 }));
      await fireEvent.press(screen.getByLabelText('OP'));
      await act(async () => (mapboxMock().__props.ShapeSource.self.onPress as (e: unknown) => void)({ features: [{ properties: {} }], coordinates: { latitude: 38.9003, longitude: -77.0002 }, point: {} }));
      expect(useOp.getState()).toMatchObject({ phase: 'on', at: { lat: 38.9, lon: -77 } });
      expect(Haptics.impactAsync).toHaveBeenCalledWith(Haptics.ImpactFeedbackStyle.Light);
    });

    it('starting UNIT while picking cancels OP picking', async () => {
      await openMap();
      await fireEvent.press(screen.getByLabelText('OP'));
      await fireEvent.press(screen.getByLabelText('UNIT'));
      expect(useOp.getState().phase).toBe('off');
      await mapPress(-77.1, 38.95);
      expect(useOp.getState().phase).toBe('off');
      expect(topMenu(useMenu.getState())?.id).toBe('unit.add');
    });

    it('pressing OP again cancels picking', async () => {
      await openMap();
      await fireEvent.press(screen.getByLabelText('OP'));
      expect(screen.getByLabelText('OP')).toBeSelected();
      await fireEvent.press(screen.getByLabelText('OP'));
      expect(useOp.getState().phase).toBe('off');
      expect(screen.queryByTestId('place-bar')).toBeNull();
    });

    it('in OP mode an item tap opens its menu without moving the camera', async () => {
      const { ctx, id } = await openMap();
      const p = await placePoint(ctx, { missionId: id, coord: { lat: 38.9, lon: -77 }, sidc: 'SHGPUCI--------', name: 'HOS-1' });
      if (!p.ok) throw new Error('setup');
      await stakeOnMap();
      await act(async () =>
        (mapboxMock().__props.ShapeSource.points.onPress as (e: unknown) => void)({ features: [{ properties: { id: p.value.id, sidc: 'SHGPUCI--------' } }], coordinates: { latitude: 38.9, longitude: -77 }, point: {} }),
      );
      expect(await screen.findByLabelText('Edit')).toBeTruthy();
      expect(useOp.getState().phase).toBe('on');
      expect(mapboxMock().__camera.setCamera).not.toHaveBeenCalled();
    });

    it('in OP mode zoom, North and Recenter do not move the camera', async () => {
      await openMap();
      await act(async () => usePresence.getState().setSelfPosition({ position: { lat: 38.9, lon: -77 }, accuracyM: 5, timestamp: 1 }));
      await act(async () => useInteraction.getState().setCamera({ center: { lat: 38.9, lon: -77 }, zoom: 14, bearing: 30 }));
      await stakeOnMap();
      // The zoom buttons give way to the eye height slider in OP mode.
      expect(screen.queryByLabelText('Zoom in')).toBeNull();
      expect(screen.getByTestId('op-eye-slider')).toBeTruthy();
      // North-up is hidden in OP mode, where it cannot move the camera.
      expect(screen.queryByLabelText('North up')).toBeNull();
      // The ME row shows the OP in OP mode, so there is no Recenter to press.
      expect(screen.queryByLabelText('Recenter on me')).toBeNull();
      await fireEvent.press(screen.getByTestId('dock-self'));
      expect(mapboxMock().__camera.setCamera).not.toHaveBeenCalled();
    });

    it('in OP mode an open menu covers the readout dock instead of pushing it up', async () => {
      await openMap();
      await stakeOnMap();
      const before = StyleSheet.flatten(screen.getByTestId('map-controls-bottom').props.style).bottom;
      await act(async () => useMenu.setState({ panelFrame: { side: 'bottom', size: 320 } }));
      expect(StyleSheet.flatten(screen.getByTestId('map-controls-bottom').props.style).bottom).toBe(before);
    });

    it('in OP mode a minimized menu bar pushes the readout dock up instead of covering it', async () => {
      await openMap();
      await stakeOnMap();
      const before = StyleSheet.flatten(screen.getByTestId('map-controls-bottom').props.style).bottom;
      await act(async () => useMenu.setState({ panelFrame: { side: 'bottom', size: 48 }, panelMinimized: true }));
      expect(StyleSheet.flatten(screen.getByTestId('map-controls-bottom').props.style).bottom).toBeGreaterThan(before);
    });

    it('in OP mode Exit floats alone bottom right under the eye slider, and the dock keeps the CTR readout FROM OP', async () => {
      await openMap();
      await stakeOnMap();
      expect(screen.queryByTestId('bar-over-dock')).toBeNull();
      expect(screen.queryByTestId('op-bar')).toBeNull();
      expect(screen.getByTestId('op-side')).toContainElement(screen.getByTestId('op-eye-slider'));
      expect(screen.getByLabelText('Exit')).toBeTruthy();
      expect(screen.getByTestId('dock-center')).toBeTruthy();
      expect(screen.getByTestId('readout-from-op')).toHaveTextContent('FROM OP');
    });

    it('Exit eases back to normal 3D over the OP, facing the same way', async () => {
      await openMap();
      await act(async () => useInteraction.getState().setCamera({ center: { lat: 38.9, lon: -77 }, zoom: 14, bearing: 30 }));
      await fireEvent.press(screen.getByLabelText('OP'));
      await fireEvent.press(screen.getByLabelText('Add at center'));
      mapboxMock().__camera.setCamera.mockClear();
      await fireEvent.press(screen.getByLabelText('Exit'));
      expect(useOp.getState().phase).toBe('off');
      expect(mapboxMock().__camera.setCamera).toHaveBeenCalledWith(expect.objectContaining({ centerCoordinate: [-77, 38.9], zoomLevel: 15, pitch: 60, heading: 30 }));
    });

    it('turning 3D off in OP mode exits and flattens', async () => {
      await openMap();
      await stakeOnMap();
      await fireEvent.press(screen.getByLabelText('3D'));
      expect(useOp.getState().phase).toBe('off');
      expect(useSettings.getState().terrain3d).toBe(false);
      expect(mapboxMock().__camera.setCamera).toHaveBeenCalledTimes(1);
      expect(mapboxMock().__camera.setCamera).toHaveBeenLastCalledWith(expect.objectContaining({ centerCoordinate: [-77.1, 38.95], zoomLevel: 15, pitch: 0 }));
    });

    it('the OP button exits OP mode', async () => {
      await openMap();
      await stakeOnMap();
      await fireEvent.press(screen.getByLabelText('OP'));
      expect(useOp.getState().phase).toBe('off');
      expect(mapboxMock().__camera.setCamera).toHaveBeenCalledWith(expect.objectContaining({ zoomLevel: 15, pitch: 60 }));
    });

    it('in OP mode tapping the OP row does not start following', async () => {
      await openMap();
      await act(async () => usePresence.getState().setSelfPosition({ position: { lat: 38.9, lon: -77 }, accuracyM: 5, timestamp: 1 }));
      await stakeOnMap();
      await fireEvent.press(screen.getByTestId('dock-self'));
      await fireEvent.press(screen.getByLabelText('Exit'));
      mapboxMock().__camera.setCamera.mockClear();
      await act(async () => usePresence.getState().setSelfPosition({ position: { lat: 38.95, lon: -77.05 }, accuracyM: 5, timestamp: 2 }));
      expect(mapboxMock().__camera.setCamera).not.toHaveBeenCalled();
    });

    it('MEASURE works inside OP mode: it stays in OP mode and shows the measure bar', async () => {
      await openMap();
      await stakeOnMap();
      mapboxMock().__camera.setCamera.mockClear();
      await fireEvent.press(screen.getByLabelText('MEASURE'));
      expect(useOp.getState().phase).toBe('on');
      expect(useMeasure.getState().active).toBe(true);
      expect(screen.getByTestId('measure-bar')).toBeTruthy();
      expect(screen.getByLabelText('MEASURE')).toBeSelected();
      expect(mapboxMock().__camera.setCamera).not.toHaveBeenCalled();
    });

    it('UNIT works inside OP mode: a map tap opens the Add menu there without leaving OP mode or moving the camera', async () => {
      await openMap();
      await stakeOnMap();
      mapboxMock().__camera.setCamera.mockClear();
      await fireEvent.press(screen.getByLabelText('UNIT'));
      expect(useOp.getState().phase).toBe('on');
      expect(screen.getByLabelText('UNIT')).toBeSelected();
      expect(screen.getByTestId('place-bar')).toBeTruthy();
      await act(async () => (mapboxMock().__props.MapView.main.onPress as (f: unknown) => void)({ geometry: { type: 'Point', coordinates: [-77.02, 38.91] } }));
      expect(topMenu(useMenu.getState())?.id).toBe('unit.add');
      expect(useOp.getState().phase).toBe('on');
      expect(mapboxMock().__camera.setCamera).not.toHaveBeenCalled();
    });

    it('POINT works inside OP mode at the crosshair (CTR)', async () => {
      await openMap();
      await stakeOnMap();
      await fireEvent.press(screen.getByLabelText('POINT'));
      expect(useOp.getState().phase).toBe('on');
      await fireEvent.press(within(screen.getByTestId('place-bar')).getByLabelText(/CTR|center/i));
      expect(topMenu(useMenu.getState())?.id).toBe('point.add');
      expect(useOp.getState().phase).toBe('on');
    });

    it('PLOT works inside OP mode', async () => {
      await openMap();
      await stakeOnMap();
      await fireEvent.press(screen.getByLabelText('PLOT'));
      expect(useOp.getState().phase).toBe('on');
      expect(screen.getByTestId('quick-plot-entry')).toBeTruthy();
    });

    it('LINE and POLYGON exit OP mode', async () => {
      await openMap();
      await stakeOnMap();
      await fireEvent.press(screen.getByLabelText('LINE'));
      expect(useOp.getState().phase).toBe('off');
      await act(async () => useMenu.getState().closeMenu());
      await stakeOnMap();
      await fireEvent.press(screen.getByLabelText('POLYGON'));
      expect(useOp.getState().phase).toBe('off');
    });

    it('follow mode does not survive staking: after Exit a new fix does not recenter', async () => {
      await openMap();
      await act(async () => usePresence.getState().setSelfPosition({ position: { lat: 38.9, lon: -77 }, accuracyM: 5, timestamp: 1 }));
      await fireEvent.press(screen.getByLabelText('Recenter on me'));
      await stakeOnMap();
      expect(useInteraction.getState().followMode).toBe(false);
      await fireEvent.press(screen.getByLabelText('Exit'));
      mapboxMock().__camera.setCamera.mockClear();
      await act(async () => usePresence.getState().setSelfPosition({ position: { lat: 38.95, lon: -77.05 }, accuracyM: 5, timestamp: 2 }));
      expect(mapboxMock().__camera.setCamera.mock.calls.some((c) => (c[0] as { centerCoordinate?: number[] }).centerCoordinate)).toBe(false);
    });

    it('closing a menu in OP mode does not move the camera', async () => {
      await openMap();
      await stakeOnMap();
      await act(async () => useMenu.getState().setPanelFrame({ side: 'bottom', size: 380 }));
      await act(async () => useMenu.getState().setPanelFrame(null));
      expect(mapboxMock().__camera.setCamera).not.toHaveBeenCalled();
    });

    it('leaving the map exits OP mode', async () => {
      await openMap();
      await stakeOnMap();
      expect(useOp.getState().phase).toBe('on');
      await screen.unmount();
      expect(useOp.getState().phase).toBe('off');
    });

    it('does not save the mission camera while in OP mode', async () => {
      const { ctx, id } = await openMap();
      const props = mapboxMock().__props.MapView.main as { onCameraChanged: (s: unknown) => void; onMapIdle: (s: unknown) => void };
      const state = (gesture: boolean) => ({ properties: { center: [-77, 38.9], zoom: 11, heading: 10 }, gestures: { isGestureActive: gesture } });
      await act(async () => props.onCameraChanged(state(true)));
      await stakeOnMap();
      await act(async () => props.onMapIdle(state(false)));
      await screen.unmount();
      expect(await getMissionCamera(ctx.db, id)).toBeNull();
    });
  });

  describe('manual location', () => {
    // Same helpers as the OP mode tests.
    const mapPress = (lon: number, lat: number) =>
      act(async () => (mapboxMock().__props.MapView.main.onPress as (f: unknown) => void)({ type: 'Feature', geometry: { type: 'Point', coordinates: [lon, lat] }, properties: {} }));
    const openMap = async () => {
      const ctx = makeTestContext();
      const r = await createMission(ctx, { name: 'Op Iron' });
      if (!r.ok) throw new Error('setup');
      await renderWithProviders(<MapScreen missionId={r.value.id} />, ctx);
      await screen.findByTestId('map-view');
      await act(async () => usePresence.getState().setLocationStatus('denied'));
    };
    const openBox = async () => {
      await openMap();
      await fireEvent.press(screen.getByLabelText('Set your location'));
    };

    it('tapping the ME readout with location off opens the box; Choose on map hides it until a map tap fills the grid', async () => {
      await openBox();
      expect(screen.getByText('MY POSITION')).toBeTruthy();
      await fireEvent.press(screen.getByText('Choose on map'));
      expect(screen.queryByText('MY POSITION')).toBeNull();
      expect(screen.getByText('Tap your position')).toBeTruthy();
      await mapPress(-77.1, 38.95);
      expect(screen.queryByText('Tap your position')).toBeNull();
      expect(screen.getByText('Adjust on map')).toBeTruthy();
      expect(useManualEntry.getState().chosen).toEqual({ lat: 38.95, lon: -77.1 });
      expect(useMyLocation.getState().manual).toBeNull();
    });

    it('CTR on the choosing bar chooses the crosshair', async () => {
      await openBox();
      await act(async () => useInteraction.getState().setCamera({ center: { lat: 38.9, lon: -77 }, zoom: 14, bearing: 0 }));
      await fireEvent.press(screen.getByText('Choose on map'));
      await fireEvent.press(screen.getByLabelText('Add at center'));
      expect(useManualEntry.getState()).toMatchObject({ phase: 'entry', chosen: { lat: 38.9, lon: -77 } });
    });

    it('a map tap while the box is open (not choosing) keeps the box and saves nothing', async () => {
      await openBox();
      await mapPress(-77.1, 38.95);
      expect(screen.getByText('MY POSITION')).toBeTruthy();
      expect(useManualEntry.getState().chosen).toBeNull();
      expect(useMyLocation.getState().manual).toBeNull();
    });

    it('opening a menu while choosing ends choosing and closes the box', async () => {
      await openBox();
      await fireEvent.press(screen.getByText('Choose on map'));
      await act(async () => useMenu.getState().openMenu('layers', {}));
      expect(useManualEntry.getState().phase).toBe('closed');
      expect(screen.queryByText('Tap your position')).toBeNull();
    });

    it('opening the box ends quick plot', async () => {
      await openMap();
      await act(async () => useQuickPlot.getState().open());
      await fireEvent.press(screen.getByLabelText('Set your location'));
      expect(useQuickPlot.getState().entryOpen).toBe(false);
      expect(screen.getByText('MY POSITION')).toBeTruthy();
    });

    it('previews the spot on the map while the box is open', async () => {
      await openBox();
      await act(async () => useManualEntry.getState().choose({ lat: 38.95, lon: -77.1 }));
      const shape = mapboxMock().__props.ShapeSource['manual-preview'].shape as { features: { geometry: { coordinates: number[] } }[] };
      expect(shape.features).toHaveLength(1);
      expect(shape.features[0].geometry.coordinates[0]).toBeCloseTo(-77.1, 4);
    });

    it.each(['UNIT', 'POINT', 'MEASURE', 'OP'])('%s while choosing ends choosing and closes the box, so the tool gets the next tap', async (tool) => {
      await openBox();
      await fireEvent.press(screen.getByText('Choose on map'));
      await fireEvent.press(screen.getByLabelText(tool));
      expect(useManualEntry.getState().phase).toBe('closed');
      expect(screen.queryByText('Tap your position')).toBeNull();
      expect(screen.queryByText('MY POSITION')).toBeNull();
    });

    it('PLOT with the box open closes the box (the two never overlap)', async () => {
      await openBox();
      await fireEvent.press(screen.getByLabelText('PLOT'));
      expect(useQuickPlot.getState().entryOpen).toBe(true);
      expect(useManualEntry.getState().phase).toBe('closed');
    });

    it('Cancel while choosing returns to the box with the typed grid unchanged', async () => {
      await openBox();
      await fireEvent.changeText(screen.getByLabelText('Easting'), '1234');
      await fireEvent.press(screen.getByText('Choose on map'));
      await act(async () => useInteraction.getState().setCamera({ center: { lat: -33.9, lon: 151.2 }, zoom: 14, bearing: 0 }));
      await fireEvent.press(screen.getByLabelText('Cancel'));
      expect(screen.getByText('MY POSITION')).toBeTruthy();
      expect(screen.getByLabelText('Easting')).toHaveDisplayValue('1234');
    });
  });
});
