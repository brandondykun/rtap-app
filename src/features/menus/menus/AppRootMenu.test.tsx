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
  useInvitesStore.setState({ invites: [], requests: [] });
  useMenu.setState(INITIAL_MENU);
  useInteraction.setState(INITIAL_INTERACTION);
  useAccount.setState(DEFAULT_ACCOUNT);
  useMenu.getState().openMenu('app.root', {});
});

const SIGNED_IN = {
  id: '6f1c1f9e-6b3c-4c8e-9f27-2d6f0c0a1b2c',
  email: 'viper1@ridgeline.team',
  email_confirmed: true,
  public_id: 'VPR123',
  date_joined: '2026-11-19T00:00:00Z',
  subscription: null,
  subscription_ended_at: null,
};
const NOTE = 'New: accounts. Sign in to get ready for team sharing.';

describe('AppRootMenu', () => {
  it('badges Switch mission with the number of waiting invites, and only invites', async () => {
    useInvitesStore.setState({ invites: [{ id: 'i1' }, { id: 'i2' }] as never, requests: [{ id: 'r1' }] as never });
    await renderWithProviders(<AppRootMenu params={{}} missionId="m1" />);
    expect(screen.getByTestId('invites-badge')).toHaveTextContent('2');
  });

  it('no badge while no invite waits', async () => {
    useInvitesStore.setState({ invites: [], requests: [{ id: 'r1' }] as never });
    await renderWithProviders(<AppRootMenu params={{}} missionId="m1" />);
    expect(screen.queryByTestId('invites-badge')).toBeNull();
  });

  it('switches mission by going back to the list, leaving the menu open for the picture', async () => {
    // The router acts after the next render: closing first would slide the map back to full width
    // and drop the panel before the leaving picture is cropped. The mission screen closes the menu
    // as it unmounts.
    await renderWithProviders(<AppRootMenu params={{}} missionId="m1" />);
    await fireEvent.press(screen.getByText('Switch mission'));
    await waitFor(() => expect(mockRouter.back).toHaveBeenCalled());
    expect(useMenu.getState().stack.map((e) => e.id)).toEqual(['app.root']);
  });

  it('leaves the picture to the mission screen (beforeRemove) so it is taken once', async () => {
    await renderWithProviders(<AppRootMenu params={{}} missionId="m1" />);
    await fireEvent.press(screen.getByText('Switch mission'));
    expect(mockRouter.back).toHaveBeenCalledTimes(1);
  });

  it('replaces to the list when there is no history', async () => {
    mockRouter.canGoBack.mockReturnValueOnce(false);
    await renderWithProviders(<AppRootMenu params={{}} missionId="m1" />);
    await fireEvent.press(screen.getByText('Switch mission'));
    await waitFor(() => expect(mockRouter.replace).toHaveBeenCalledWith('/'));
  });

  it('a Team row: Share this mission until it has teammates; it closes the menu and opens the Team screen for this mission', async () => {
    await renderWithProviders(<AppRootMenu params={{}} missionId="m1" />);
    const team = screen.getByRole('button', { name: 'Team' });
    expect(screen.getByText('Share this mission')).toBeTruthy();
    await fireEvent.press(team);
    expect(useMenu.getState().stack).toEqual([]);
    expect(mockRouter.push).toHaveBeenCalledWith({ pathname: '/team/[missionId]', params: { missionId: 'm1' } });
  });

  it('opens the About page', async () => {
    await renderWithProviders(<AppRootMenu params={{}} missionId="m1" />);
    await fireEvent.press(screen.getByText('About'));
    expect(useMenu.getState().stack).toEqual([]);
    expect(mockRouter.push).toHaveBeenCalledWith('/about');
  });

  it('opens Settings in place of the menu (its Close closes it)', async () => {
    await renderWithProviders(<AppRootMenu params={{}} missionId="m1" />);
    const rows = screen.getAllByRole('button').map((b) => b.props.accessibilityLabel as string);
    expect(rows.filter((l) => ['Switch mission', 'Account', 'Settings', 'About'].includes(l))).toEqual(['Switch mission', 'Account', 'Settings', 'About']);
    await fireEvent.press(screen.getByText('Settings'));
    expect(useMenu.getState().stack.map((e) => e.id)).toEqual(['settings']);
  });

  it('shows the current mission: name, counts, when it was saved and the square under the crosshair', async () => {
    const ctx = makeTestContext();
    const m = await createMission(ctx, { name: 'Mission 1' });
    if (!m.ok) throw new Error('setup');
    await placePoint(ctx, { missionId: m.value.id, coord: { lat: 38.9, lon: -77 }, sidc: 'SHGPUCI--------', name: 'HOS-1' });
    useInteraction.getState().setCamera({ center: { lat: 38.9, lon: -77 }, zoom: 12, bearing: 0 });
    await renderWithProviders(<AppRootMenu params={{}} missionId={m.value.id} />, ctx);
    const card = within(screen.getByTestId('current-mission-card'));
    expect(card.getByText('Current mission')).toBeTruthy();
    expect(await card.findByText('Mission 1')).toBeTruthy();
    expect(await card.findByLabelText('1 unit · 0 points · 0 lines · 0 polygons')).toBeTruthy();
    expect(await card.findByTestId('current-mission-saved')).toHaveTextContent(/^Saved .+ · 18S UJ$/);
    expect(card.getByRole('button', { name: 'Switch mission' })).toBeTruthy();
  });

  it('the current mission card carries the shared mark once the mission has teammates; none while only on this phone or only uploaded', async () => {
    const ctx = makeTestContext({ synced: true });
    const m = await createMission(ctx, { name: 'Mission 1' });
    if (!m.ok) throw new Error('setup');
    useAccount.setState({ user: SIGNED_IN });
    const view = await renderWithProviders(<AppRootMenu params={{}} missionId={m.value.id} />, ctx);
    const card = within(screen.getByTestId('current-mission-card'));
    expect(await card.findByText('Mission 1')).toBeTruthy();
    expect(card.queryByTestId('mission-card-shared')).toBeNull();
    const join = async (publicId: string, owner: 0 | 1) => {
      const data = { mission_id: m.value.id, public_id: publicId, callsign: publicId, is_owner: owner, state: 'active', departure_reason: '', joined_at: '2026-11-20T00:00:00Z' };
      await ctx.db.execute('INSERT INTO ps_data__synced_mission_members (id, data) VALUES (?, ?)', [`r-${publicId}`, JSON.stringify(data)]);
    };
    // Uploaded: the server's only row is the owner's. Nobody else is in it, so it isn't marked shared.
    await join(SIGNED_IN.public_id, 1);
    await waitFor(async () => expect((await ctx.db.getAll('SELECT 1 FROM mission_members')).length).toBe(1));
    await new Promise((r) => setTimeout(r, 100));
    expect(card.queryByTestId('mission-card-shared')).toBeNull();
    await join('HAWK-2345', 0);
    await join('VIPR-2345', 0);
    expect(await card.findByText('Shared · 3')).toBeTruthy();
    const tag = card.getByTestId('mission-card-shared');
    expect(within(tag).getByText('Owner')).toBeTruthy();
    view.unmount();
  });

  it('names the app in the header and says what Settings and About hold', async () => {
    await renderWithProviders(<AppRootMenu params={{}} missionId="m1" />);
    expect(screen.getByText('RTAP')).toBeTruthy();
    expect(screen.getByText('Grid format, units, display')).toBeTruthy();
    expect(screen.getByText(/^Toolbar guide/)).toBeTruthy();
  });

  describe('Account', () => {
    it('signed out, says so and opens Sign in over the menu', async () => {
      await renderWithProviders(<AppRootMenu params={{}} missionId="m1" />);
      expect(screen.getByText('Sign in or create an account')).toBeTruthy();
      await fireEvent.press(screen.getByRole('button', { name: 'Account' }));
      expect(mockRouter.push).toHaveBeenCalledWith('/account/sign-in?from=menu');
      // Sign in's back returns to the menu; signing in closes it.
      expect(useMenu.getState().stack.map((e) => e.id)).toEqual(['app.root']);
    });

    it('signed in, shows the email and opens Account', async () => {
      useAccount.setState({ user: SIGNED_IN });
      await renderWithProviders(<AppRootMenu params={{}} missionId="m1" />);
      expect(screen.getByText('viper1@ridgeline.team')).toBeTruthy();
      await fireEvent.press(screen.getByRole('button', { name: 'Account' }));
      expect(mockRouter.push).toHaveBeenCalledWith('/account');
    });

    it('opening it answers the accounts note', async () => {
      useAccount.setState({ accountsNote: 'show' });
      await renderWithProviders(<AppRootMenu params={{}} missionId="m1" />);
      await fireEvent.press(screen.getByRole('button', { name: 'Account' }));
      expect(useAccount.getState().accountsNote).toBe('done');
    });
  });

  describe('the accounts note', () => {
    it('shows above the links while it is to be shown', async () => {
      useAccount.setState({ accountsNote: 'show' });
      await renderWithProviders(<AppRootMenu params={{}} missionId="m1" />);
      expect(screen.getByText(NOTE)).toBeTruthy();
      const order = screen.getAllByRole('button').map((b) => b.props.accessibilityLabel as string);
      expect(order.indexOf('Sign in')).toBeLessThan(order.indexOf('Account'));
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
