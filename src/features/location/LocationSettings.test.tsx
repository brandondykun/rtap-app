import { act, fireEvent, screen } from '@testing-library/react-native';
import { Linking } from 'react-native';

import { formatCoordinate } from '@/features/map/interaction/readout';
import { INITIAL_INTERACTION, useInteraction } from '@/stores/interaction';
import { INITIAL_MANUAL_ENTRY, useManualEntry } from '@/stores/manual-entry';
import { INITIAL_MENU, useMenu } from '@/stores/menu';
import { DEFAULT_MY_LOCATION, useMyLocation } from '@/stores/my-location';
import { INITIAL_PRESENCE, usePresence } from '@/stores/presence';
import { DEFAULT_PROFILE, useProfile } from '@/stores/profile';
import { DEFAULT_SETTINGS, useSettings } from '@/stores/settings';
import { DEFAULT_ACCOUNT, useAccount } from '@/stores/account';
import { LIVE_SWITCH_HINT, LIVE_SWITCH_LABEL } from '@/features/live/messages';
import { renderWithProviders } from '@/test-utils/render';

import { SettingsScreen } from '../settings/SettingsScreen';

const DC = { lat: 38.8977, lon: -77.0365 };
const NOTICE = 'Location is off. Your GPS position is hidden until you turn it on.';

const mockRouter = { push: jest.fn(), back: jest.fn() };
jest.mock('expo-router', () => ({
  get router() {
    return mockRouter;
  },
  useRouter: () => mockRouter,
}));

beforeEach(() => {
  jest.clearAllMocks();
  useSettings.setState(DEFAULT_SETTINGS);
  useInteraction.setState(INITIAL_INTERACTION);
  useInteraction.getState().setCamera({ center: DC, zoom: 12, bearing: 0 });
  useMenu.setState(INITIAL_MENU);
  useProfile.setState(DEFAULT_PROFILE);
  usePresence.setState(INITIAL_PRESENCE);
  useMyLocation.setState(DEFAULT_MY_LOCATION);
  useManualEntry.setState(INITIAL_MANUAL_ENTRY);
  useAccount.setState(DEFAULT_ACCOUNT);
});

const renderSettings = async () => {
  await renderWithProviders(<SettingsScreen />);
};

describe('Location in Settings', () => {
  it('with location off, shows the notice first, with Open Settings, and GPS greyed out', async () => {
    const open = jest.spyOn(Linking, 'openSettings').mockResolvedValue();
    usePresence.getState().setLocationStatus('denied');
    await renderSettings();
    expect(screen.getByText(NOTICE)).toBeTruthy();
    await fireEvent.press(screen.getByText('Open Settings'));
    expect(open).toHaveBeenCalled();
    expect(screen.getByLabelText('GPS').props.accessibilityState).toMatchObject({ disabled: true });
  });

  it('has no notice while location is on, and Location comes right after Units', async () => {
    usePresence.getState().setLocationStatus('granted');
    await renderSettings();
    expect(screen.queryByText(NOTICE)).toBeNull();
    expect(screen.getAllByTestId(/^menu-section-/).slice(0, 4).map((n) => n.props.testID)).toEqual([
      'menu-section-Coordinates',
      'menu-section-Angles',
      'menu-section-Altitude',
      'menu-section-Use my position from',
    ]);
    expect(screen.getByLabelText('GPS').props.accessibilityState).toMatchObject({ selected: true, disabled: false });
  });

  it('shows the manual position only while Manual is chosen; switching to GPS clears it', async () => {
    usePresence.getState().setLocationStatus('granted');
    await renderSettings();
    expect(screen.queryByTestId('menu-section-Manual position')).toBeNull();
    await fireEvent.press(screen.getByLabelText('Manual'));
    expect(useMyLocation.getState().source).toBe('manual');
    expect(screen.getByText('Not set')).toBeTruthy();
    expect(screen.getByLabelText('Set')).toBeTruthy();
    await act(async () => useMyLocation.getState().setManual(DC));
    expect(screen.getByText(formatCoordinate(DC, 'mgrs'))).toBeTruthy();
    expect(screen.getByLabelText('Change')).toBeTruthy();
    await fireEvent.press(screen.getByLabelText('GPS'));
    expect(useMyLocation.getState()).toMatchObject({ source: 'gps', manual: null });
    expect(screen.queryByTestId('menu-section-Manual position')).toBeNull();
  });

  it('offers the dev Fake GPS switch only while Manual is chosen', async () => {
    await renderSettings();
    expect(screen.queryByLabelText('Fake GPS (dev)')).toBeNull();
    await act(async () => useMyLocation.getState().setManual(DC));
    await fireEvent(screen.getByLabelText('Fake GPS (dev)'), 'valueChange', true);
    expect(useMyLocation.getState().devFakeGps).toBe(true);
  });

  it('Change leaves the Settings screen for the map and opens the box with the saved position', async () => {
    useMyLocation.getState().setManual(DC);
    await renderSettings();
    await fireEvent.press(screen.getByLabelText('Change'));
    expect(mockRouter.back).toHaveBeenCalledTimes(1);
    expect(useManualEntry.getState()).toMatchObject({ phase: 'entry', origin: 'settings', start: DC });
  });

  it('Set with no position opens the empty box from Settings', async () => {
    useMyLocation.getState().switchToManual();
    await renderSettings();
    await fireEvent.press(screen.getByLabelText('Set'));
    expect(useManualEntry.getState()).toMatchObject({ phase: 'entry', origin: 'settings', start: null });
  });
});

describe('Share my location in Settings', () => {
  const user = (live_locations: boolean) => ({
    id: '6f1c1f9e-6b3c-4c8e-9f27-2d6f0c0a1b2c',
    email: 'viper1@ridgeline.team',
    email_confirmed: true,
    public_id: 'VPR123',
    date_joined: '2026-11-19T00:00:00Z',
    subscription: null,
    subscription_ended_at: null, op_passes: [],
    live_locations,
    max_hosted_missions: 100,
  });

  it('is not shown when signed out', async () => {
    await renderSettings();
    expect(screen.queryByLabelText(LIVE_SWITCH_LABEL)).toBeNull();
  });

  it('is not shown when signed in but live locations are off for the account', async () => {
    useAccount.setState({ user: user(false) });
    await renderSettings();
    expect(screen.queryByLabelText(LIVE_SWITCH_LABEL)).toBeNull();
    expect(screen.queryByText(LIVE_SWITCH_HINT)).toBeNull();
  });

  it('shows the switch with its hint when signed in with live locations on, and toggling sets it', async () => {
    useAccount.setState({ user: user(true) });
    await renderSettings();
    expect(LIVE_SWITCH_LABEL).toBe('Share my location');
    expect(LIVE_SWITCH_HINT).toBe('Your team sees where you are while you have a shared mission open.');
    expect(screen.getByText(LIVE_SWITCH_HINT)).toBeTruthy();
    expect(screen.getByLabelText(LIVE_SWITCH_LABEL).props.value).toBe(true);
    await fireEvent(screen.getByLabelText(LIVE_SWITCH_LABEL), 'valueChange', false);
    expect(useSettings.getState().shareLocation).toBe(false);
    // Off owes the server a DELETE of this phone's position (this build has no API, so it stays owed).
    expect(useSettings.getState().liveDeletePending).toBe(true);
  });
});
