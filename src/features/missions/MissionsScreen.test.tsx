import { act, fireEvent, screen, waitFor, within } from '@testing-library/react-native';
import * as SafeArea from 'react-native-safe-area-context';
import { NEVER } from 'rxjs';

import { AccountFileError, openAccountOnPhone } from '@/features/account/phone-switch';

import { placePoint } from '@/features/map-items/commands';
import * as sharingApi from '@/features/sharing/api';
import * as missionsRepository from '@/features/missions/repository';
import { openScanner } from '@/features/sharing/open-scanner';
import { useInvitesStore } from '@/stores/invites';
import { addNotice } from '@/features/sharing/notices';
import { CommandContextProvider } from '@/lib/db/command-context-provider';
import { makeTestContext } from '@/lib/db/test-database';
import { restoreOriginals } from '@/lib/sync/first-copy';
import { recordProblems, RESTORE_REFUSED } from '@/lib/sync/problems';
import { emptyUploadQueue, switchToSynced, shareAllMissions } from '@/lib/sync/test-fixtures';
import { DEFAULT_ACCOUNT, useAccount } from '@/stores/account';
import { DEFAULT_PHONE_ACCOUNTS, usePhoneAccounts, type PhoneAccount } from '@/stores/phone-accounts';
import { DEFAULT_PROFILE, useProfile } from '@/stores/profile';
import { DEFAULT_SETTINGS, useSettings } from '@/stores/settings';
import { useToast } from '@/stores/toast';
import { renderWithProviders } from '@/test-utils/render';
import { ThemeProvider } from '@/theme/ThemeProvider';

import { createMission, deleteMission, markMissionOpened } from './commands';
import { MissionsScreen } from './MissionsScreen';

const mockRouter = { push: jest.fn(), replace: jest.fn(), back: jest.fn(), canGoBack: jest.fn(() => true) };
const mockFocus = { focused: true };
jest.mock('expo-router', () => ({
  useRouter: () => mockRouter,
  useIsFocused: () => mockFocus.focused,
  useFocusEffect: (effect: () => void) => (jest.requireActual('react') as typeof import('react')).useEffect(effect, [effect]),
}));

jest.mock('@/features/account/phone-switch', () => {
  const actual = jest.requireActual('@/features/account/phone-switch');
  return { ...actual, openAccountOnPhone: jest.fn() };
});
const mockOpenAccount = openAccountOnPhone as jest.Mock;

jest.mock('@/features/sharing/open-scanner', () => ({ openScanner: jest.fn() }));
jest.mock('@/features/sharing/api', () => ({
  ...jest.requireActual('@/features/sharing/api'),
  myInvites: jest.fn(async () => ({ ok: true, value: [] })),
  myRequests: jest.fn(async () => ({ ok: true, value: [] })),
}));

const mockSeed = jest.fn(async (..._args: unknown[]) => ({ ok: true as const, value: { missionId: 'seeded' } }));
jest.mock('@/features/dev/commands', () => ({ PERF_SEED_COUNT: 5000, seedPerformanceMission: (...a: unknown[]) => mockSeed(...a) }));

const mockDims = { width: 390, height: 844, scale: 3, fontScale: 1 };
jest.mock('react-native/Libraries/Utilities/useWindowDimensions', () => ({ __esModule: true, default: () => mockDims }));

const HOSTILE_INF = 'SHGPUCI--------';
const at = { lat: 38.8977, lon: -77.0365 };

// The swipeable's library gesture callbacks are only workletized by the app's Metro build, not in
// Jest; ignore that one test-environment warning and keep every other console error visible.
const consoleError = console.error;
beforeAll(() => {
  jest.spyOn(console, 'error').mockImplementation((...args: unknown[]) => {
    if (typeof args[0] === 'string' && args[0].includes('Some of the callbacks in the gesture are worklets')) return;
    consoleError(...args);
  });
});

beforeEach(() => {
  jest.clearAllMocks();
  Object.assign(mockDims, { width: 390, height: 844 });
  useSettings.setState(DEFAULT_SETTINGS);
  useProfile.setState({ ...DEFAULT_PROFILE, callsignPrompted: true });
  usePhoneAccounts.setState(DEFAULT_PHONE_ACCOUNTS);
  useToast.setState({ toast: null });
  useAccount.setState(DEFAULT_ACCOUNT);
  useInvitesStore.setState({ invites: [], requests: [], waiting: {} });
  mockFocus.focused = true;
});

describe('MissionsScreen toast', () => {
  it("a picker switch whose file won't open shows the error on screen", async () => {
    const A: PhoneAccount = { userId: 'a', publicId: 'AAAA-1111', callsign: 'WHITE RABBIT', email: 'a@email.com', file: 'rtap.db' };
    const B: PhoneAccount = { userId: 'b', publicId: 'BBBB-2222', callsign: 'BLUE FOX', email: 'b@email.com', file: 'rtap-b.db' };
    usePhoneAccounts.setState({ accounts: [A, B], openUserId: 'a' });
    mockOpenAccount.mockRejectedValue(new AccountFileError(new Error('x')));
    await renderWithProviders(<MissionsScreen />);
    await fireEvent.press(await screen.findByRole('button', { name: 'Missions of a@email.com, WHITE RABBIT. Choose account' }));
    await fireEvent.press(screen.getByRole('button', { name: "Open missions of b@email.com, BLUE FOX" }));
    expect(await screen.findByText("Couldn't open this account's missions on this device. Try again.")).toBeTruthy();
  });

  it('closes the keyboard when the missions are dragged', async () => {
    await renderWithProviders(<MissionsScreen />, makeTestContext());
    expect(await screen.findByTestId('missions-scroll')).toBeTruthy();
    expect(screen.getByTestId('missions-scroll').props.keyboardDismissMode).toBe('on-drag');
  });

  it('in landscape sits over the missions, centered beside the account column, under the top safe area', async () => {
    // The safe-area mock is a jest.fn already: put its own implementation back after (a spy's restore wouldn't).
    const insets = SafeArea.useSafeAreaInsets as jest.Mock;
    const original = insets.getMockImplementation();
    insets.mockReturnValue({ top: 0, right: 47, bottom: 21, left: 59 });
    try {
      Object.assign(mockDims, { width: 844, height: 390 });
      useToast.getState().show('Saved.', 'info');
      await renderWithProviders(<MissionsScreen />);
      expect(await screen.findByText('Saved.')).toBeTruthy();
      // Inside the missions part (itself inside the side safe areas), so the card centers over the missions.
      expect(within(screen.getByTestId('missions-part')).getByTestId('missions-toast')).toHaveStyle({ position: 'absolute', top: 0, left: 0, right: 0, bottom: 0 });
      // Under the top safe area (none here, in landscape), plus the gap.
      expect(within(screen.getByTestId('missions-toast')).getByTestId('toast')).toHaveStyle({ top: 8 });
    } finally {
      insets.mockReset();
      insets.mockImplementation(original);
    }
  });

  it('shows no toast while another screen is on top, and drops the one it showed on leaving', async () => {
    useToast.getState().show('Saved.', 'info');
    const ctx = makeTestContext();
    const view = await renderWithProviders(<MissionsScreen />, ctx);
    const note = 'Saved.';
    expect(await screen.findByText(note)).toBeTruthy();
    // A mission opens over the list: the toast doesn't wait in the store to show over the map.
    mockFocus.focused = false;
    await view.rerender(
      <CommandContextProvider value={ctx}>
        <ThemeProvider theme="dark">
          <MissionsScreen />
        </ThemeProvider>
      </CommandContextProvider>,
    );
    expect(screen.queryByText(note)).toBeNull();
    expect(useToast.getState().toast).toBeNull();
    // A toast raised while the list is under another screen isn't drawn under it.
    await act(async () => useToast.getState().show('Point deleted.', 'info'));
    expect(screen.queryByText('Point deleted.')).toBeNull();
  });

});

describe('MissionsScreen callsign screen', () => {
  it('opens the callsign screen on first launch', async () => {
    useProfile.setState(DEFAULT_PROFILE);
    await renderWithProviders(<MissionsScreen />);
    expect(await screen.findByText('No missions yet')).toBeTruthy();
    expect(mockRouter.push).toHaveBeenCalledWith('/callsign');
  });

  it('in development, Reset callsign clears it and opens the sheet as on first launch', async () => {
    useProfile.getState().setCallsign('HAWK');
    await renderWithProviders(<MissionsScreen />);
    await fireEvent.press(await screen.findByRole('button', { name: 'Developer menu' }));
    await fireEvent.press(screen.getByRole('button', { name: 'Reset callsign' }));
    expect(useProfile.getState()).toMatchObject({ callsign: null, callsignPrompted: false });
    expect(mockRouter.push).toHaveBeenCalledWith('/callsign');
  });

  it('in development, Landing shows the landing screen again', async () => {
    useProfile.getState().markLandingSeen();
    await renderWithProviders(<MissionsScreen />);
    await fireEvent.press(await screen.findByRole('button', { name: 'Developer menu' }));
    await fireEvent.press(screen.getByRole('button', { name: 'Landing' }));
    expect(useProfile.getState().landingSeen).toBe(false);
  });

  it('does not open it once it has been answered', async () => {
    await renderWithProviders(<MissionsScreen />);
    expect(await screen.findByText('No missions yet')).toBeTruthy();
    expect(mockRouter.push).not.toHaveBeenCalledWith('/callsign');
  });
});

describe('MissionsScreen', () => {
  it('shows an empty state that opens the create sheet', async () => {
    await renderWithProviders(<MissionsScreen />);
    expect(await screen.findByText('No missions yet')).toBeTruthy();
    // The side padding is inside the scroll, so its scroll bar runs at the screen's edge.
    expect(screen.getByTestId('missions-empty').props.contentContainerStyle).toContainEqual({ paddingHorizontal: 16 });
    await fireEvent.press(screen.getByText('Create mission'));
    // It stays on Missions once made, where the empty Hosting group says the next step.
    expect(mockRouter.push).toHaveBeenCalledWith({ pathname: '/missions/new', params: { stay: '1' } });
    await fireEvent.press(screen.getByRole('link', { name: 'How RTAP works' }));
    expect(mockRouter.push).toHaveBeenCalledWith('/help');
  });

  it('signed out, Join a mission opens the sheet that says joining needs an account', async () => {
    await renderWithProviders(<MissionsScreen />);
    await fireEvent.press(await screen.findByRole('button', { name: 'Join a mission' }));
    expect(mockRouter.push).toHaveBeenCalledWith('/missions/join');
    expect(openScanner).not.toHaveBeenCalled();
  });

  it('signed in, Join a mission opens the sheet to scan or type the code, not the camera straight away', async () => {
    useAccount.setState({ ...DEFAULT_ACCOUNT, user: { id: 'u1', email: 'a@b.com', email_confirmed: true, public_id: 'VPR123', subscription: null, op_passes: [] } as never });
    await renderWithProviders(<MissionsScreen />, makeTestContext());
    await fireEvent.press(await screen.findByRole('button', { name: 'Join a mission' }));
    expect(mockRouter.push).toHaveBeenCalledWith('/missions/join');
    expect(openScanner).not.toHaveBeenCalled();
  });

  // Three missions: Op Iron opened first, then Op Cobra (the last opened); Op Zulu never opened.
  async function threeMissions() {
    const ctx = makeTestContext();
    const iron = await createMission(ctx, { name: 'Op Iron' });
    const cobra = await createMission(ctx, { name: 'Op Cobra' });
    const zulu = await createMission(ctx, { name: 'Op Zulu' });
    if (!iron.ok || !cobra.ok || !zulu.ok) throw new Error('setup');
    await markMissionOpened(ctx, iron.value.id);
    await markMissionOpened(ctx, cobra.value.id);
    await placePoint(ctx, { missionId: iron.value.id, coord: at, sidc: HOSTILE_INF, name: 'HOS-1' });
    await placePoint(ctx, { missionId: iron.value.id, coord: at, sidc: HOSTILE_INF, name: 'HOS-2' });
    return { ctx, cobraId: cobra.value.id };
  }
  const order = () => screen.getAllByLabelText(/^Open /).map((n) => n.props.accessibilityLabel);

  it('lists every mission by Recent, the last opened one highlighted and not pinned', async () => {
    const { ctx } = await threeMissions();
    await renderWithProviders(<MissionsScreen />, ctx);
    expect(await screen.findByLabelText('2 units · 0 points · 0 lines · 0 polygons')).toBeTruthy();
    expect(screen.getByText('MISSIONS')).toBeTruthy();
    // Only personal missions: that group first under All, then empty Hosting and Joined, saying how to fill them;
    // every pill, the empty ones at 0.
    expect(screen.getByText('PERSONAL  ·  3')).toBeTruthy();
    expect(screen.getByText('HOSTING  ·  0')).toBeTruthy();
    expect(screen.getByTestId('missions-empty-hosting')).toBeTruthy();
    expect(screen.getByLabelText('Hosting, 0 missions')).toBeTruthy();
    expect(order()).toEqual(['Open Op Cobra', 'Open Op Iron', 'Open Op Zulu']);
    expect(screen.getAllByText('Last')).toHaveLength(1);
    expect(screen.getByLabelText('Open Op Cobra').props.accessibilityHint).toBe('Last opened. On device');
    expect(screen.getByText('Never opened')).toBeTruthy();
  });

  it('marks each mission on a synced file waiting to upload; a synced one has no mark', async () => {
    const ctx = makeTestContext({ synced: true });
    const iron = await createMission(ctx, { name: 'Op Iron' });
    const cobra = await createMission(ctx, { name: 'Op Cobra' });
    if (!iron.ok || !cobra.ok) throw new Error('setup');
    await emptyUploadQueue(ctx.db);
    await placePoint(ctx, { missionId: iron.value.id, coord: at, sidc: HOSTILE_INF, name: 'HOS-1' });
    await renderWithProviders(<MissionsScreen />, ctx);
    await waitFor(() => expect(within(screen.getByLabelText('Open Op Iron')).getByLabelText('Waiting to upload')).toBeTruthy());
    expect(within(screen.getByLabelText('Open Op Cobra')).queryByLabelText('Synced')).toBeNull();
  });

  it('a refused mission shows on Missions with Try again: dimmed, not openable, until it comes back', async () => {
    const ctx = makeTestContext();
    const alpha = await createMission(ctx, { name: 'Op Alpha' });
    const bravo = await createMission(ctx, { name: 'Op Bravo' });
    if (!alpha.ok || !bravo.ok) throw new Error('setup');
    await placePoint(ctx, { missionId: alpha.value.id, coord: at, sidc: HOSTILE_INF, name: 'HOS-1' });
    // Alpha was opened last: its refused card still sorts first, by its original's times.
    await markMissionOpened(ctx, alpha.value.id);
    await switchToSynced(ctx.db);
    await shareAllMissions(ctx.db);
    await emptyUploadQueue(ctx.db);
    // Alpha's first copy was refused and restored; the restored copy was refused too, and the download took both off.
    const copy = (await restoreOriginals(ctx.db, [alpha.value.id])).get(alpha.value.id)!;
    await emptyUploadQueue(ctx.db);
    await ctx.db.execute('DELETE FROM ps_data__synced_map_items WHERE id IN (SELECT id FROM map_items WHERE mission_id IN (?, ?))', [alpha.value.id, copy]);
    await ctx.db.execute('DELETE FROM ps_data__synced_missions WHERE id IN (?, ?)', [alpha.value.id, copy]);
    await recordProblems(ctx.db, [{ rowId: copy, table: 'missions', missionId: alpha.value.id, code: RESTORE_REFUSED, field: null, detail: null, createdAt: 1 }]);
    const synced = { ...ctx, synced: true };
    await renderWithProviders(<MissionsScreen />, synced);

    const card = await screen.findByTestId('refused-mission-card');
    expect(within(card).getByText('Op Alpha')).toBeTruthy();
    expect(within(card).getByText("Didn't sync. It's saved on this device.")).toBeTruthy();
    expect(within(card).getByLabelText('1 unit · 0 points · 0 lines · 0 polygons')).toBeTruthy();
    // In the list where it was: first, before Op Bravo.
    expect(screen.getAllByText(/^Op (Alpha|Bravo)$/).map((t) => t.props.children)).toEqual(['Op Alpha', 'Op Bravo']);
    // It can't be opened until it syncs.
    expect(screen.queryByLabelText('Open Op Alpha')).toBeNull();
    await fireEvent.press(within(card).getByText('Op Alpha'));
    expect(mockRouter.push).not.toHaveBeenCalled();

    await fireEvent.press(within(card).getByRole('button', { name: 'Try again Op Alpha' }));

    // Back under a new id, waiting to upload, as a mission like any other.
    expect(await screen.findByLabelText('Open Op Alpha')).toBeTruthy();
    expect(screen.queryByTestId('refused-mission-card')).toBeNull();
  });

  it('sharing notices sit at the top until dismissed; departed missions are left off the list', async () => {
    const { ctx, cobraId } = await threeMissions();
    await addNotice(ctx.db, { missionId: cobraId, missionName: 'Op Cobra', reason: 'removed', departedAt: '2026-11-20T10:00:00Z', now: 1 });
    await ctx.db.execute('INSERT INTO departed_missions (id, mission_id, departed_at, created_at) VALUES (?, ?, ?, ?)', [cobraId, cobraId, '', 1]);
    await renderWithProviders(<MissionsScreen />, ctx);

    const text = 'You were removed from Op Cobra. Your copy is kept on this device.';
    const notice = await screen.findByTestId('notice-card');
    expect(within(notice).getByText(text)).toBeTruthy();
    expect(order()).toEqual(['Open Op Iron', 'Open Op Zulu']);

    await fireEvent.press(within(notice).getByRole('button', { name: `Dismiss: ${text}` }));
    await waitFor(() => expect(screen.queryByTestId('notice-card')).toBeNull());
    expect(await ctx.db.getOptional('SELECT dismissed_at FROM sharing_notices WHERE dismissed_at IS NOT NULL')).toBeTruthy();
  });

  it('a notice shows above the empty state too', async () => {
    const ctx = makeTestContext();
    await addNotice(ctx.db, { missionId: 'm-1', missionName: 'Op Cobra', reason: 'force_removed', departedAt: 'x', now: 1 });
    await renderWithProviders(<MissionsScreen />, ctx);
    expect(await screen.findByText('Op Cobra was removed from this device by its owner.')).toBeTruthy();
    expect(screen.getByText('No missions yet')).toBeTruthy();
  });

  it('marks nothing on a file that does not sync', async () => {
    const { ctx } = await threeMissions();
    await renderWithProviders(<MissionsScreen />, ctx);
    await screen.findByLabelText('2 units · 0 points · 0 lines · 0 polygons');
    for (const text of ['Synced', 'Waiting to upload', 'Needs fixing']) expect(screen.queryByLabelText(text)).toBeNull();
  });

  it('Oldest reverses the opened missions and is remembered; the last opened keeps its highlight', async () => {
    const { ctx } = await threeMissions();
    await renderWithProviders(<MissionsScreen />, ctx);
    await screen.findByLabelText('Open Op Cobra');
    await fireEvent.press(screen.getByRole('button', { name: 'Sort: Recent. Tap for Oldest' }));
    expect(order()).toEqual(['Open Op Iron', 'Open Op Cobra', 'Open Op Zulu']);
    expect(useSettings.getState().missionSort).toBe('oldest');
    expect(screen.getByLabelText('Open Op Cobra').props.accessibilityHint).toBe('Last opened. On device');
  });

  it('searches by name: filters, says when nothing matches, and Cancel brings the list back', async () => {
    const { ctx } = await threeMissions();
    await renderWithProviders(<MissionsScreen />, ctx);
    await fireEvent.press(await screen.findByLabelText('Search missions'));
    await fireEvent.changeText(screen.getByPlaceholderText('Search by name'), 'iron');
    expect(order()).toEqual(['Open Op Iron']);
    await fireEvent.changeText(screen.getByPlaceholderText('Search by name'), 'zzz');
    expect(screen.getByText('No missions match “zzz”')).toBeTruthy();
    await fireEvent.press(screen.getByText('Cancel'));
    expect(order()).toHaveLength(3);
  });

  it('sits on the darker screen colour, so the mission cards stand out', async () => {
    await renderWithProviders(<MissionsScreen />);
    expect(screen.getByTestId('missions-screen').props.className).toContain('bg-surface-sunken');
  });

  it.each([false, true])('the account section and MISSIONS row stay put; the groups scroll with the missions (landscape: %p)', async (landscape) => {
    if (landscape) Object.assign(mockDims, { width: 844, height: 390 });
    const { ctx } = await threeMissions();
    await renderWithProviders(<MissionsScreen />, ctx);
    await screen.findByLabelText('Open Op Cobra');
    const list = screen.getByTestId('missions-scroll');
    const scroll = within(list);
    expect(scroll.queryByTestId('missions-account')).toBeNull();
    expect(scroll.queryByTestId('missions-header')).toBeNull();
    expect(screen.getByTestId('missions-account')).toBeTruthy();
    expect(screen.getByTestId('missions-header')).toBeTruthy();
    expect(scroll.getByText('PERSONAL  ·  3')).toBeTruthy();
    // A divider under the MISSIONS row once the list has scrolled under it.
    expect(screen.getByTestId('missions-header-divider').props.className).toContain('bg-transparent');
    await fireEvent.scroll(list, { nativeEvent: { contentOffset: { x: 0, y: 40 } } });
    expect(screen.getByTestId('missions-header-divider').props.className).toContain('bg-border-subtle');
  });

  it('portrait: the account section sits above the MISSIONS row', async () => {
    const { ctx } = await threeMissions();
    await renderWithProviders(<MissionsScreen />, ctx);
    await screen.findByLabelText('Open Op Cobra');
    const [first, second, third] = screen.getAllByTestId(/^(missions-account|missions-divider|missions-header)$/);
    expect([first.props.testID, second.props.testID, third.props.testID]).toEqual(['missions-account', 'missions-divider', 'missions-header']);
  });

  it('while the missions are read: a spinner after a moment, then the list in its place', async () => {
    const ctx = makeTestContext();
    await createMission(ctx, { name: 'Op Iron' });
    // The list's query held back: what shows while it runs.
    const spy = jest.spyOn(missionsRepository, 'observeMissionSummaries').mockReturnValue(NEVER);
    try {
      await renderWithProviders(<MissionsScreen />, ctx);
      expect(await screen.findByLabelText('Loading missions')).toBeTruthy();
      expect(screen.queryByTestId('missions-empty')).toBeNull();
    } finally {
      spy.mockRestore();
    }
  });

  it('my requests to join show under Joined, where the mission lands once approved: the list, not the empty screen', async () => {
    useAccount.setState({ ...DEFAULT_ACCOUNT, user: { id: 'u1', email: 'a@b.com', public_id: 'VPR123', op_passes: [] } as never });
    const waiting = { id: 'r1', mission_id: 'm-c', mission_name: 'Op Cobra', member_count: 2, state: 'pending' as const, created_at: 'x' };
    jest.mocked(sharingApi.myRequests).mockResolvedValue({ ok: true, value: [waiting] });
    await renderWithProviders(<MissionsScreen />, makeTestContext());
    const card = await screen.findByTestId('request-card');
    expect(within(card).getByText('Op Cobra')).toBeTruthy();
    expect(within(card).getByText('Waiting for approval')).toBeTruthy();
    expect(within(card).getByRole('button', { name: 'Cancel' })).toBeTruthy();
    expect(screen.queryByTestId('missions-empty')).toBeNull();
    // In place of the dashed Join card, + Join on the heading; not at the top with invitations.
    expect(screen.queryByTestId('missions-empty-joined')).toBeNull();
    expect(screen.getByRole('button', { name: 'Join' })).toBeTruthy();
    expect(screen.queryByTestId('invites-section')).toBeNull();
    jest.mocked(sharingApi.myRequests).mockResolvedValue({ ok: true, value: [] });
  });

  it('a waiting join request goes as soon as its mission arrives on this device, without a pull-down', async () => {
    const ctx = makeTestContext();
    const missionId = '0b8e3c5e-1a2b-4c3d-8e9f-0a1b2c3d4e5f';
    useAccount.setState({ ...DEFAULT_ACCOUNT, user: { id: 'u1', email: 'a@b.com', public_id: 'VPR123', op_passes: [] } as never });
    const waiting = { id: 'r1', mission_id: missionId, mission_name: 'Op Cobra', member_count: 2, state: 'pending' as const, created_at: 'x' };
    const listed = jest.mocked(sharingApi.myRequests);
    listed.mockResolvedValue({ ok: true, value: [waiting] });
    await renderWithProviders(<MissionsScreen />, ctx);
    expect(await screen.findByText('Waiting for approval')).toBeTruthy();
    // Approved: the server no longer lists the request, and the mission arrives (through sync on a phone).
    listed.mockResolvedValue({ ok: true, value: [] });
    listed.mockClear();
    await ctx.db.execute('INSERT INTO missions (id, name, created_at, updated_at) VALUES (?, ?, ?, ?)', [missionId, 'Op Cobra', 1, 1]);
    expect(await screen.findByLabelText('Open Op Cobra')).toBeTruthy();
    await waitFor(() => expect(screen.queryByText('Waiting for approval')).toBeNull());
    // And the lists are fetched again, to match the server.
    expect(listed).toHaveBeenCalled();
    listed.mockResolvedValue({ ok: true, value: [] });
  });

  it('deleting the last mission while searching ends the search, so the account section and empty state come back', async () => {
    const ctx = makeTestContext();
    const iron = await createMission(ctx, { name: 'Op Iron' });
    if (!iron.ok) throw new Error('setup');
    await renderWithProviders(<MissionsScreen />, ctx);
    await fireEvent.press(await screen.findByLabelText('Search missions'));
    // Deleted from its ⋯ sheet.
    await act(async () => void (await deleteMission(ctx, iron.value.id)));
    expect(await screen.findByText('No missions yet')).toBeTruthy();
    expect(screen.getByTestId('missions-account')).toBeTruthy();
    await createMission(ctx, { name: 'Op Cobra' });
    expect(await screen.findByLabelText('Open Op Cobra')).toBeTruthy();
    expect(screen.queryByPlaceholderText('Search by name')).toBeNull();
  });

  it('portrait: searching keeps the top row (the NOT SIGNED IN pill and ☰) and folds away what is under it', async () => {
    const { ctx } = await threeMissions();
    await renderWithProviders(<MissionsScreen />, ctx);
    expect(screen.getByTestId('missions-account-details')).toBeTruthy();
    await fireEvent.press(await screen.findByLabelText('Search missions'));
    expect(screen.getByTestId('missions-account')).toBeTruthy();
    expect(screen.getByRole('button', { name: /^Not signed in\. / })).toBeTruthy();
    expect(screen.queryByTestId('missions-account-details')).toBeNull();
    expect(screen.queryByTestId('missions-divider')).toBeNull();
    await fireEvent.press(screen.getByText('Cancel'));
    expect(screen.getByTestId('missions-account-details')).toBeTruthy();
  });

  it('landscape: the account section in its own column, the missions beside it', async () => {
    Object.assign(mockDims, { width: 844, height: 390 });
    const { ctx } = await threeMissions();
    await renderWithProviders(<MissionsScreen />, ctx);
    await screen.findByLabelText('Open Op Cobra');
    const column = within(screen.getByTestId('missions-account-column'));
    expect(column.getByTestId('missions-account')).toBeTruthy();
    expect(column.queryByTestId('missions-header')).toBeNull();
    expect(column.queryByLabelText('Open Op Cobra')).toBeNull();
    // Searching keeps the column: the field has the right side's own top.
    await fireEvent.press(screen.getByLabelText('Search missions'));
    expect(screen.getByTestId('missions-account')).toBeTruthy();
  });

  it('landscape: the list holds its own side padding, so the scrollbar runs beside the cards, not over them', async () => {
    Object.assign(mockDims, { width: 844, height: 390 });
    const { ctx } = await threeMissions();
    await renderWithProviders(<MissionsScreen />, ctx);
    await screen.findByLabelText('Open Op Cobra');
    const style = screen.getByTestId('missions-scroll').props.contentContainerStyle;
    expect(style).toMatchObject({ paddingLeft: 20, paddingRight: 12 });
  });

  it('landscape: the topographic backdrop is drawn as wide as the open account column, not across the missions', async () => {
    Object.assign(mockDims, { width: 844, height: 390 });
    await renderWithProviders(<MissionsScreen />);
    await screen.findByText('No missions yet');
    // The clip around it narrows with the column as it folds (an animated width, which the test renderer doesn't run).
    expect(within(screen.getByTestId('missions-backdrop')).getByTestId('auth-grid').props.style.width).toBe(Math.round(844 * 0.32));
  });

  it('landscape: the missions have a right edge for the header divider to meet; portrait has none', async () => {
    const { ctx } = await threeMissions();
    await renderWithProviders(<MissionsScreen />, ctx);
    // The list's queries answer before each check, so none lands after the test.
    await screen.findByLabelText('2 units · 0 points · 0 lines · 0 polygons');
    expect(screen.getByTestId('missions-part').props.className).not.toContain('border-r');
    await screen.unmount();
    Object.assign(mockDims, { width: 844, height: 390 });
    await renderWithProviders(<MissionsScreen />, ctx);
    await screen.findByLabelText('2 units · 0 points · 0 lines · 0 polygons');
    expect(screen.getByTestId('missions-part').props.className).toContain('border-r border-border-subtle');
  });

  it('no missions yet: the account section above the empty state, in both orientations', async () => {
    await renderWithProviders(<MissionsScreen />);
    expect(await screen.findByText('No missions yet')).toBeTruthy();
    expect(screen.getByTestId('missions-account')).toBeTruthy();
    await screen.unmount();
    Object.assign(mockDims, { width: 844, height: 390 });
    await renderWithProviders(<MissionsScreen />);
    expect(await screen.findByText('No missions yet')).toBeTruthy();
    expect(within(screen.getByTestId('missions-account-column')).getByTestId('missions-account')).toBeTruthy();
  });

  it('opens a mission and offers New when the list is not empty', async () => {
    const ctx = makeTestContext();
    const iron = await createMission(ctx, { name: 'Op Iron' });
    if (!iron.ok) throw new Error('setup');
    await renderWithProviders(<MissionsScreen />, ctx);

    await fireEvent.press(await screen.findByLabelText('Open Op Iron'));
    expect(mockRouter.push).toHaveBeenCalledWith({
      pathname: '/missions/[missionId]',
      params: { missionId: iron.value.id },
    });
    await fireEvent.press(screen.getByLabelText('New mission'));
    expect(mockRouter.push).toHaveBeenCalledWith('/missions/new');
  });

  it('in development, keeps the header to one small Developer menu button, its actions inside', async () => {
    await renderWithProviders(<MissionsScreen />);
    await screen.findByRole('button', { name: 'Developer menu' });
    for (const name of ['Seed 5k', 'Reset callsign', 'Landing']) expect(screen.queryByRole('button', { name })).toBeNull();
    await fireEvent.press(screen.getByRole('button', { name: 'Developer menu' }));
    expect(screen.getByTestId('dev-menu')).toBeTruthy();
  });

  it('seeds a 5k performance mission in development builds', async () => {
    await renderWithProviders(<MissionsScreen />);
    await fireEvent.press(await screen.findByRole('button', { name: 'Developer menu' }));
    await fireEvent.press(screen.getByRole('button', { name: 'Seed 5k' }));
    expect(mockSeed).toHaveBeenCalledWith(expect.anything(), { count: 5000 });
    expect(mockRouter.push).toHaveBeenCalledWith({ pathname: '/missions/[missionId]', params: { missionId: 'seeded' } });
  });

  it("a card doesn't swipe: no Edit or Delete behind it, its ⋯ sheet has them", async () => {
    const ctx = makeTestContext();
    const iron = await createMission(ctx, { name: 'Op Iron' });
    if (!iron.ok) throw new Error('setup');
    await renderWithProviders(<MissionsScreen />, ctx);
    await screen.findByLabelText('Open Op Iron');
    expect(screen.queryByLabelText('Edit Op Iron')).toBeNull();
    expect(screen.queryByLabelText('Delete Op Iron')).toBeNull();
    await fireEvent.press(screen.getByLabelText('More for Op Iron'));
    expect(mockRouter.push).toHaveBeenCalledWith({ pathname: '/missions/actions/[missionId]', params: { missionId: iron.value.id, name: 'Op Iron' } });
  });
});

describe('MissionsScreen invites', () => {
  const USER = { id: 'u1', email: 'a@b.com', email_confirmed: true, public_id: 'VPR123', date_joined: 'x', subscription: null, op_passes: [] };
  const invite = { id: 'i1', mission: { id: 'm1', name: 'Op Northfield', member_count: 3 }, invited_by_callsign: 'HAWK' };

  it('fetches when Missions opens and shows the invites section at the top', async () => {
    useAccount.setState({ ...DEFAULT_ACCOUNT, user: USER as never });
    (sharingApi.myInvites as jest.Mock).mockResolvedValueOnce({ ok: true, value: [invite] });
    await renderWithProviders(<MissionsScreen />, makeTestContext());
    const section = await screen.findByTestId('invites-section');
    expect(within(section).getByText('Op Northfield')).toBeTruthy();
    expect(sharingApi.myInvites).toHaveBeenCalled();
  });

  it('signed out: no fetch, no section', async () => {
    await renderWithProviders(<MissionsScreen />, makeTestContext());
    await screen.findByTestId('missions-scroll');
    expect(sharingApi.myInvites).not.toHaveBeenCalled();
    expect(screen.queryByTestId('invites-section')).toBeNull();
  });

  it('pull-to-refresh fetches again', async () => {
    useAccount.setState({ ...DEFAULT_ACCOUNT, user: USER as never });
    const ctx = makeTestContext();
    await createMission(ctx, { name: 'Op Cobra' });
    await renderWithProviders(<MissionsScreen />, ctx);
    const list = await screen.findByTestId('missions-scroll');
    (sharingApi.myInvites as jest.Mock).mockClear();
    await act(async () => {
      list.props.refreshControl.props.onRefresh();
    });
    expect(sharingApi.myInvites).toHaveBeenCalledTimes(1);
  });

  it('asks once when Missions opens, and not again on a timer (the inbox stamp, through sync, says when to)', async () => {
    jest.useFakeTimers({ doNotFake: ['nextTick', 'setImmediate'] });
    try {
      useAccount.setState({ ...DEFAULT_ACCOUNT, user: USER as never });
      await renderWithProviders(<MissionsScreen />, makeTestContext());
      await screen.findByTestId('missions-scroll');
      await waitFor(() => expect(sharingApi.myInvites).toHaveBeenCalled());
      (sharingApi.myInvites as jest.Mock).mockClear();
      await act(async () => jest.advanceTimersByTime(60_000));
      expect(sharingApi.myInvites).not.toHaveBeenCalled();
    } finally {
      jest.useRealTimers();
    }
  });

  it("a mission with join requests waiting shows how many on its card; the tag opens Team for it", async () => {
    useAccount.setState({ ...DEFAULT_ACCOUNT, user: USER as never });
    const ctx = makeTestContext();
    const r = await createMission(ctx, { name: 'Op Iron' });
    if (!r.ok) throw new Error('setup');
    useInvitesStore.setState({ waiting: { [r.value.id]: 3 } });
    await renderWithProviders(<MissionsScreen />, ctx);
    const tag = await screen.findByRole('button', { name: '3 requests waiting' });
    await fireEvent.press(tag);
    expect(mockRouter.push).toHaveBeenCalledWith({ pathname: '/team/[missionId]', params: { missionId: r.value.id } });
  });

  it('no Scan to join in the header: joining is in the Joined group', async () => {
    useAccount.setState({ ...DEFAULT_ACCOUNT, user: USER as never });
    const ctx = makeTestContext();
    await createMission(ctx, { name: 'Op Iron' });
    await renderWithProviders(<MissionsScreen />, ctx);
    expect(await screen.findByLabelText('Open Op Iron')).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Scan to join' })).toBeNull();
    await fireEvent.press(screen.getByTestId('missions-empty-joined'));
    expect(mockRouter.push).toHaveBeenCalledWith('/missions/join');
  });
});
