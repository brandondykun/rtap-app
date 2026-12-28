import { act, fireEvent, screen, waitFor, within } from '@testing-library/react-native';

import { getSymbolImage } from '@/features/symbology/render/get-symbol-image';
import { MenuHost } from '@/features/menus/MenuHost';
import * as roles from '@/features/sharing/roles';
import { makeTestContext } from '@/lib/db/test-database';
import { DEFAULT_ACCOUNT, useAccount } from '@/stores/account';
import { useInvitesStore } from '@/stores/invites';
import { INITIAL_DRAFT, useDraft } from '@/stores/draft';
import { useLocationSharing } from '@/stores/location-sharing';
import { INITIAL_MENU, topMenu, useMenu } from '@/stores/menu';
import { INITIAL_TEAMMATES, useTeammates } from '@/stores/teammates';
import { renderWithProviders } from '@/test-utils/render';

import { TEAM_MENU } from '@/features/live/messages';

const mockPush = jest.fn();
jest.mock('expo-router', () => ({ useRouter: () => ({ push: mockPush, replace: jest.fn(), back: jest.fn(), canGoBack: () => true }) }));

const mockRun = { running: true, read: true };
jest.mock('@/features/sharing/mission-run', () => ({
  ...jest.requireActual('@/features/sharing/mission-run'),
  useMissionRun: () => (!mockRun.read ? null : {
    run: { startedAt: 1, endedAt: null, runsUntil: null, locationStoppedAt: null, createdAt: 1_699_000_000_000 },
    state: mockRun.running ? 'running' : 'stopped',
    now: 0,
  }),
}));

const member = (publicId: string, callsign: string, rank = ''): roles.Member => ({
  publicId, callsign, firstName: '', lastName: '', rank, missionCallsign: '', missionRank: '', missionRole: '', missionLeader: false, callsignNote: '', isOwner: false, joinedAt: '2026-01-01',
});
const MEMBERS = [member('me', 'ME-SIX', 'CPT'), member('a', 'ALPHA', 'SGT'), member('b', 'BRAVO'), member('c', 'CHARLIE'), member('d', 'DELTA')];
const mate = (publicId: string, lat: number, over = {}) => ({ publicId, lat, lon: -77, heading: null, accuracy: 4, seenAtMs: Date.now() - 1_000, source: 'live' as const, ...over });

beforeEach(() => {
  mockPush.mockClear();
  mockRun.running = true;
  mockRun.read = true;
  useMenu.setState(INITIAL_MENU);
  useDraft.setState(INITIAL_DRAFT);
  useAccount.setState({ ...DEFAULT_ACCOUNT, user: { public_id: 'me', live_locations: true } as never });
  useLocationSharing.setState({ byMission: { m1: { on: true, ackStop: null, lastStop: null } }, liveClearPending: [], legacyOffBefore: null });
  // ALPHA on the map, BRAVO in the background, CHARLIE last seen 3 min ago, DELTA not sharing.
  useTeammates.setState({
    missionId: 'm1',
    byPublicId: {
      a: mate('a', 38.1),
      b: mate('b', 38.2, { source: 'background' }),
      c: mate('c', 38.3, { seenAtMs: Date.now() - 180_000 }),
    },
  });
  jest.spyOn(roles, 'observeMissionAccess').mockImplementation(() => {
    const { of } = jest.requireActual('rxjs');
    return of({ role: 'member', canInvite: false, members: MEMBERS, joinedAt: '2026-01-01' });
  });
});
afterEach(() => {
  jest.restoreAllMocks();
  useTeammates.setState(INITIAL_TEAMMATES);
  useAccount.setState(DEFAULT_ACCOUNT);
  useInvitesStore.setState({ waiting: {} });
});

async function openTeam() {
  await renderWithProviders(<MenuHost landscape={false} missionId="m1" />, makeTestContext({ synced: true }));
  await act(async () => useMenu.getState().openMenu('team', {}));
  await screen.findByRole('header');
  await screen.findByText('ALPHA');
}

// A row is named "<callsign>, <status>".
const row = (name: string) => screen.getByLabelText(new RegExp(`^${name.replace(/[()]/g, '\\$&')}, `));

describe('TeamMenu', () => {
  it("says each teammate's role after their callsign, and the screen reader hears it too", async () => {
    jest.mocked(getSymbolImage).mockImplementation(async (sidc) => ({ uri: `file:///s/${sidc}.png`, scale: 3 }));
    jest.spyOn(roles, 'observeMissionAccess').mockImplementation(() => {
      const { of } = jest.requireActual('rxjs');
      const medic = { ...member('a', 'ALPHA', 'SGT'), missionRole: '110102', missionLeader: true };
      return of({ role: 'member', canInvite: false, members: [member('me', 'ME-SIX', 'CPT'), medic, member('b', 'BRAVO'), member('c', 'CHARLIE'), member('d', 'DELTA')], joinedAt: '2026-01-01' });
    });
    await renderWithProviders(<MenuHost landscape={false} missionId="m1" />, makeTestContext({ synced: true }));
    await act(async () => useMenu.getState().openMenu('team', {}));
    await screen.findByText('ALPHA · Medic, leader');
    expect(screen.getByLabelText(/^ALPHA, Medic, leader, /)).toBeTruthy();
    await waitFor(() => expect(within(screen.getByLabelText(/^ALPHA, Medic, leader, /)).getByTestId('symbol-10032700711101020000')).toBeTruthy());
    jest.mocked(getSymbolImage).mockImplementation(async () => null);
    // No role: the callsign alone.
    expect(screen.getByLabelText(/^BRAVO, /)).toBeTruthy();
    expect(within(screen.getByLabelText(/^BRAVO, /)).getByText('BRAVO')).toBeTruthy();
  });

  it('the header says Team, with no member count, and Search and Manage team beside it', async () => {
    await openTeam();
    expect(screen.getByRole('header')).toHaveTextContent(/^Team$/);
    expect(screen.getByRole('header').props.accessibilityLabel).toBeUndefined();
    expect(screen.getByLabelText('Open search')).toBeTruthy();
    expect(screen.getByLabelText(TEAM_MENU.manage)).toBeTruthy();
    expect(screen.queryByTestId('manage-team-count')).toBeNull();
  });

  it('Manage team shows how many join requests wait on this mission, and says so', async () => {
    useInvitesStore.setState({ waiting: { m1: 2, other: 7 } });
    await openTeam();
    expect(screen.getByTestId('manage-team-count')).toHaveTextContent('2');
    expect(screen.getByLabelText(`${TEAM_MENU.manage}, 2 requests waiting`)).toBeTruthy();
  });

  it('names each row by its callsign and status, as a screen reader reads it (iOS shows UI tests only the name)', async () => {
    await openTeam();
    expect(screen.getByLabelText('ALPHA, Active · map open')).toBeTruthy();
    expect(screen.getByLabelText('DELTA, Not sharing their location')).toBeTruthy();
    expect(screen.getByLabelText('ME-SIX (you), Active · sharing your location')).toBeTruthy();
    expect(screen.getByLabelText('BRAVO, Active · in the background')).toBeTruthy();
    expect(screen.getByLabelText('CHARLIE, Last seen 3 min ago · had the map open')).toBeTruthy();
  });

  it("lists every other member with the map's marker and words, You first", async () => {
    await openTeam();
    const titles = screen.getAllByRole('button').map((b) => String(b.props.accessibilityLabel).split(', ')[0]);
    // You first, marked as you.
    expect(titles.filter((t: string) => ['ME-SIX (you)', 'ALPHA', 'BRAVO', 'CHARLIE', 'DELTA'].includes(t))).toEqual(['ME-SIX (you)', 'ALPHA', 'BRAVO', 'CHARLIE', 'DELTA']);
    expect(within(row('ME-SIX (you)')).getByText('Active · sharing your location')).toBeTruthy();
    expect(within(row('ME-SIX (you)')).getByTestId('team-marker-you')).toBeTruthy();
    // Your own card: callsign and a YOU pill, on the darker card.
    expect(within(screen.getByTestId('team-you-card')).getByText('ME-SIX')).toBeTruthy();
    expect(within(screen.getByTestId('team-you-card')).getByText(TEAM_MENU.youPill)).toBeTruthy();
    // Active reads green on active rows only; no other mark beside the words (the marker shows the state).
    expect(within(row('ME-SIX (you)')).getByTestId('team-status-active')).toBeTruthy();
    expect(within(row('ALPHA')).getByTestId('team-status-active')).toBeTruthy();
    expect(within(row('BRAVO')).getByTestId('team-status-active')).toBeTruthy();
    expect(within(row('CHARLIE')).queryByTestId('team-status-active')).toBeNull();
    expect(within(row('DELTA')).queryByTestId('team-status-active')).toBeNull();
    expect(within(row('ALPHA')).getByText('Active · map open')).toBeTruthy();
    expect(within(row('ALPHA')).getByTestId('team-marker-live')).toBeTruthy();
    expect(within(row('BRAVO')).getByText('Active · in the background')).toBeTruthy();
    expect(within(row('BRAVO')).getByTestId('team-marker-background')).toBeTruthy();
    expect(within(row('CHARLIE')).getByText('Last seen 3 min ago · had the map open')).toBeTruthy();
    expect(within(row('CHARLIE')).getByTestId('team-marker-stale-live')).toBeTruthy();
    expect(within(row('DELTA')).getByText('Not sharing their location')).toBeTruthy();
    expect(within(row('DELTA')).getByTestId('team-marker-none')).toBeTruthy();
    expect(screen.queryByText(TEAM_MENU.notRunning)).toBeNull();
  });

  it('shows You as not sharing when your switch is off, and the You row is not pressable', async () => {
    useLocationSharing.setState({ byMission: { m1: { on: false, ackStop: null, lastStop: null } } });
    await openTeam();
    expect(within(row('ME-SIX (you)')).getByText('Not sharing your location')).toBeTruthy();
    expect(within(row('ME-SIX (you)')).queryByTestId('team-status-active')).toBeNull();
    expect(row('ME-SIX (you)')).toBeDisabled();
  });

  it('centers the map on a member with a position and keeps the menu open', async () => {
    await openTeam();
    await fireEvent.press(row('BRAVO'));
    expect(useDraft.getState().lookTarget).toEqual({ lat: 38.2, lon: -77 });
    expect(topMenu(useMenu.getState())?.id).toBe('team');
  });

  it('cannot press a member who is not sharing', async () => {
    await openTeam();
    expect(row('DELTA')).toBeDisabled();
    await fireEvent.press(row('DELTA'));
    expect(useDraft.getState().lookTarget).toBeNull();
  });

  it('searches everyone, you included, by callsign or rank, says when nothing matches, and closing clears it', async () => {
    await openTeam();
    expect(screen.queryByLabelText('Search')).toBeNull();
    await fireEvent.press(screen.getByLabelText('Open search'));
    const field = screen.getByLabelText('Search');
    expect(field.props.placeholder).toBe(TEAM_MENU.searchPlaceholder);
    await fireEvent.changeText(field, 'sgt');
    expect(screen.getByText('ALPHA')).toBeTruthy();
    expect(screen.queryByText('BRAVO')).toBeNull();
    // Search narrows you too: CPT ME-SIX doesn't match "sgt".
    expect(screen.queryByLabelText(/^ME-SIX \(you\), /)).toBeNull();
    // You stay while you match, and then the list isn't empty: no no-match line.
    await fireEvent.changeText(field, 'six');
    expect(screen.getByLabelText(/^ME-SIX \(you\), /)).toBeTruthy();
    expect(screen.queryByText('ALPHA')).toBeNull();
    expect(screen.queryByText(TEAM_MENU.noMatch('six'))).toBeNull();
    await fireEvent.changeText(field, ' zulu ');
    expect(screen.queryByLabelText(/^ME-SIX \(you\), /)).toBeNull();
    expect(screen.getByText(TEAM_MENU.noMatch('zulu'))).toBeTruthy();
    await fireEvent.press(screen.getByLabelText('Close search'));
    expect(screen.queryByLabelText('Search')).toBeNull();
    expect(screen.queryByText(TEAM_MENU.noMatch('zulu'))).toBeNull();
    expect(screen.getByText('DELTA')).toBeTruthy();
    expect(screen.getByLabelText(/^ME-SIX \(you\), /)).toBeTruthy();
    await fireEvent.press(screen.getByLabelText('Open search'));
    expect(screen.getByLabelText('Search').props.value).toBe('');
  });

  it('searches by first or last name, which the rows do not show', async () => {
    jest.spyOn(roles, 'observeMissionAccess').mockImplementation(() => {
      const { of } = jest.requireActual('rxjs');
      const named = { ...member('a', 'ALPHA', 'SGT'), firstName: 'Avery', lastName: 'Maestro' };
      return of({ role: 'member', canInvite: false, members: [member('me', 'ME-SIX', 'CPT'), named, member('b', 'BRAVO')], joinedAt: '2026-01-01' });
    });
    await openTeam();
    await fireEvent.press(screen.getByLabelText('Open search'));
    for (const query of ['avery', 'Maestro']) {
      await fireEvent.changeText(screen.getByLabelText('Search'), query);
      expect(screen.getByText('ALPHA')).toBeTruthy();
      expect(screen.queryByText('BRAVO')).toBeNull();
      expect(screen.queryByLabelText(/^ME-SIX \(you\), /)).toBeNull();
    }
  });

  it('says locations show while running, and everyone reads Not sharing, when the mission is not running', async () => {
    mockRun.running = false;
    await openTeam();
    expect(screen.getByText(TEAM_MENU.notRunning)).toBeTruthy();
    expect(within(row('ME-SIX (you)')).getByText('Not sharing your location')).toBeTruthy();
    for (const name of ['ALPHA', 'BRAVO', 'CHARLIE', 'DELTA']) expect(within(row(name)).getByText('Not sharing their location')).toBeTruthy();
    expect(row('ALPHA')).toBeDisabled();
  });

  it('running with live locations off: no line, and everyone reads Not sharing', async () => {
    useAccount.setState({ ...DEFAULT_ACCOUNT, user: { public_id: 'me', live_locations: false } as never });
    await openTeam();
    expect(screen.queryByText(TEAM_MENU.notRunning)).toBeNull();
    expect(within(row('ME-SIX (you)')).getByText(TEAM_MENU.youNotSharing)).toBeTruthy();
    for (const name of ['ALPHA', 'BRAVO', 'CHARLIE', 'DELTA']) expect(within(row(name)).getByText(TEAM_MENU.notSharing)).toBeTruthy();
  });

  it('shows nothing below the header until whether the mission runs is read', async () => {
    mockRun.read = false;
    await renderWithProviders(<MenuHost landscape={false} missionId="m1" />, makeTestContext({ synced: true }));
    await act(async () => useMenu.getState().openMenu('team', {}));
    await screen.findByRole('header');
    expect(screen.queryByText('ALPHA')).toBeNull();
    expect(screen.queryByText(TEAM_MENU.notRunning)).toBeNull();
    expect(screen.queryByLabelText(/^ME-SIX \(you\), /)).toBeNull();
  });

  it('opens the Team screen from Manage team', async () => {
    await openTeam();
    await fireEvent.press(screen.getByLabelText(TEAM_MENU.manage));
    expect(mockPush).toHaveBeenCalledWith({ pathname: '/team/[missionId]', params: { missionId: 'm1' } });
  });

  it('closes with Close', async () => {
    await openTeam();
    await fireEvent.press(screen.getByLabelText('Close'));
    expect(topMenu(useMenu.getState())).toBeNull();
  });
});
