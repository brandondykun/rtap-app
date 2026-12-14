import MaterialCommunityIcons from '@expo/vector-icons/MaterialCommunityIcons';
import { fireEvent, screen, waitFor, within } from '@testing-library/react-native';

import { placePoint } from '@/features/map-items/commands';
import { createMission } from '@/features/missions/commands';
import { makeTestContext } from '@/lib/db/test-database';
import { DEFAULT_ACCOUNT, useAccount } from '@/stores/account';
import { useInvitesStore } from '@/stores/invites';
import { INITIAL_INTERACTION, useInteraction } from '@/stores/interaction';
import { INITIAL_MENU, useMenu } from '@/stores/menu';
import { renderWithProviders } from '@/test-utils/render';

import { AppRootMenu } from './AppRootMenu';

const mockRouter = { push: jest.fn(), replace: jest.fn(), back: jest.fn(), canGoBack: jest.fn(() => true) };
jest.mock('expo-router', () => ({ useRouter: () => mockRouter }));

beforeEach(() => {
  jest.clearAllMocks();
  useInvitesStore.setState({ invites: [], requests: [], waiting: {} });
  useMenu.setState(INITIAL_MENU);
  useInteraction.setState(INITIAL_INTERACTION);
  useAccount.setState(DEFAULT_ACCOUNT);
  useMenu.getState().openMenu('app.root', {});
});

const NOTE = 'New: accounts. Sign in to get ready for team sharing.';

/** An icon as it renders: its glyph in the icon font. */
const glyph = (name: string) => String.fromCodePoint(Number(MaterialCommunityIcons.getRawGlyphMap()[name as keyof ReturnType<typeof MaterialCommunityIcons.getRawGlyphMap>]));

describe('AppRootMenu', () => {
  it('badges Back to missions with the number of waiting invites, and only invites', async () => {
    useInvitesStore.setState({ invites: [{ id: 'i1' }, { id: 'i2' }] as never, requests: [{ id: 'r1' }] as never });
    await renderWithProviders(<AppRootMenu params={{}} missionId="m1" />);
    expect(screen.getByTestId('invites-badge')).toHaveTextContent('2');
  });

  it('no badge while no invite waits', async () => {
    useInvitesStore.setState({ invites: [], requests: [{ id: 'r1' }] as never });
    await renderWithProviders(<AppRootMenu params={{}} missionId="m1" />);
    expect(screen.queryByTestId('invites-badge')).toBeNull();
  });

  it('Manage team shows how many join requests wait on this mission (only this one), and says so', async () => {
    useInvitesStore.setState({ waiting: { m1: 3, other: 1 } });
    await renderWithProviders(<AppRootMenu params={{}} missionId="m1" />);
    expect(screen.getByTestId('manage-team-row-count')).toHaveTextContent('3');
    expect(screen.getByRole('button', { name: 'Manage team, 3 requests waiting' })).toBeTruthy();
    // Back to missions still counts invites only.
    expect(screen.queryByTestId('invites-badge')).toBeNull();
  });

  it('no count on Manage team while none wait here', async () => {
    useInvitesStore.setState({ waiting: { other: 1 } });
    await renderWithProviders(<AppRootMenu params={{}} missionId="m1" />);
    expect(screen.queryByTestId('manage-team-row-count')).toBeNull();
  });

  it('switches mission by going back to the list, leaving the menu open for the picture', async () => {
    // The router acts after the next render: closing first would slide the map back to full width
    // and drop the panel before the leaving picture is cropped. The mission screen closes the menu
    // as it unmounts.
    await renderWithProviders(<AppRootMenu params={{}} missionId="m1" />);
    await fireEvent.press(screen.getByRole('button', { name: 'Back to missions' }));
    await waitFor(() => expect(mockRouter.back).toHaveBeenCalled());
    expect(useMenu.getState().stack.map((e) => e.id)).toEqual(['app.root']);
  });

  it('leaves the picture to the mission screen (beforeRemove) so it is taken once', async () => {
    await renderWithProviders(<AppRootMenu params={{}} missionId="m1" />);
    await fireEvent.press(screen.getByRole('button', { name: 'Back to missions' }));
    expect(mockRouter.back).toHaveBeenCalledTimes(1);
  });

  it('replaces to the list when there is no history', async () => {
    mockRouter.canGoBack.mockReturnValueOnce(false);
    await renderWithProviders(<AppRootMenu params={{}} missionId="m1" />);
    await fireEvent.press(screen.getByRole('button', { name: 'Back to missions' }));
    await waitFor(() => expect(mockRouter.replace).toHaveBeenCalledWith('/'));
  });

  it('a Manage team row (not Team: that is the toolbar menu): Share this mission until it has teammates; it opens the Team screen for this mission at once, leaving the menu for the screen to close', async () => {
    await renderWithProviders(<AppRootMenu params={{}} missionId="m1" />);
    expect(screen.queryByRole('button', { name: 'Team' })).toBeNull();
    const team = screen.getByRole('button', { name: 'Manage team' });
    // The Team menu's own Manage team icon.
    expect(within(team).getByText(glyph('account-cog-outline'))).toBeTruthy();
    // Once the members are read (never a guessed line first).
    expect(await screen.findByText('Share this mission')).toBeTruthy();
    await fireEvent.press(team);
    // Closing it here would re-lay the map out in the same update and hold the slide up (useCloseMenuOnceShown).
    expect(useMenu.getState().stack.map((e) => e.id)).toEqual(['app.root']);
    expect(mockRouter.push).toHaveBeenCalledWith({ pathname: '/team/[missionId]', params: { missionId: 'm1' } });
  });

  it('Settings opens the Settings screen at once, leaving the menu for the screen to close', async () => {
    await renderWithProviders(<AppRootMenu params={{}} missionId="m1" />);
    const rows = screen.getAllByRole('button').map((b) => b.props.accessibilityLabel as string);
    // Account and About moved to the missions screen's menu.
    expect(rows.filter((l) => ['Back to missions', 'Manage team', 'Account', 'Settings', 'About'].includes(l))).toEqual(['Back to missions', 'Manage team', 'Settings']);
    await fireEvent.press(screen.getByText('Settings'));
    expect(useMenu.getState().stack.map((e) => e.id)).toEqual(['app.root']);
    expect(mockRouter.push).toHaveBeenCalledWith('/settings');
  });

  it('a Back to missions row names the mission it leaves, and nothing more', async () => {
    const ctx = makeTestContext();
    const m = await createMission(ctx, { name: 'Mission 5' });
    if (!m.ok) throw new Error('setup');
    await placePoint(ctx, { missionId: m.value.id, coord: { lat: 38.9, lon: -77 }, sidc: 'SHGPUCI--------', name: 'HOS-1' });
    useInteraction.getState().setCamera({ center: { lat: 38.9, lon: -77 }, zoom: 12, bearing: 0 });
    await renderWithProviders(<AppRootMenu params={{}} missionId={m.value.id} />, ctx);
    const row = screen.getByRole('button', { name: 'Back to missions' });
    await waitFor(() => expect(row).toHaveTextContent(/Back to missionsLeave Mission 5 and pick another/));
    expect(row.props.accessibilityHint).toBe('Leave Mission 5 and pick another');
    // The old card's details are gone.
    expect(screen.queryByTestId('current-mission-card')).toBeNull();
    expect(screen.queryByText('Current mission')).toBeNull();
    expect(screen.queryByText(/18S UJ/)).toBeNull();
  });

  it('names the app in the header and says what Settings holds', async () => {
    await renderWithProviders(<AppRootMenu params={{}} missionId="m1" />);
    expect(screen.getByText('RTAP')).toBeTruthy();
    expect(screen.getByText('Grid format, units, display')).toBeTruthy();
  });

  describe('the accounts note', () => {
    it('shows above the links while it is to be shown', async () => {
      useAccount.setState({ accountsNote: 'show' });
      await renderWithProviders(<AppRootMenu params={{}} missionId="m1" />);
      expect(screen.getByText(NOTE)).toBeTruthy();
      const order = screen.getAllByRole('button').map((b) => b.props.accessibilityLabel as string);
      expect(order.indexOf('Sign in')).toBeLessThan(order.indexOf('Manage team'));
    });

    it('tapping it opens Sign in and answers it', async () => {
      useAccount.setState({ accountsNote: 'show' });
      await renderWithProviders(<AppRootMenu params={{}} missionId="m1" />);
      await fireEvent.press(screen.getByRole('button', { name: 'Sign in' }));
      expect(mockRouter.push).toHaveBeenCalledWith('/account/sign-in?from=menu');
      expect(useAccount.getState().accountsNote).toBe('done');
      expect(screen.queryByText(NOTE)).toBeNull();
    });

    it('its close answers it without opening anything', async () => {
      useAccount.setState({ accountsNote: 'show' });
      await renderWithProviders(<AppRootMenu params={{}} missionId="m1" />);
      await fireEvent.press(screen.getByRole('button', { name: 'Dismiss the accounts note' }));
      expect(useAccount.getState().accountsNote).toBe('done');
      expect(screen.queryByText(NOTE)).toBeNull();
      expect(mockRouter.push).not.toHaveBeenCalled();
    });

    it('answered (or never shown), it is not there', async () => {
      useAccount.setState({ accountsNote: 'done' });
      await renderWithProviders(<AppRootMenu params={{}} missionId="m1" />);
      expect(screen.queryByText(NOTE)).toBeNull();
      await screen.unmount();
      useAccount.setState({ accountsNote: 'unset' });
      await renderWithProviders(<AppRootMenu params={{}} missionId="m1" />);
      expect(screen.queryByText(NOTE)).toBeNull();
    });
  });
});
