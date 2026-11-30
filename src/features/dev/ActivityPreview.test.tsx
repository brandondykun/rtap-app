import { fireEvent, screen, within } from '@testing-library/react-native';

import DevActivityRoute from '@/app/dev/activity';
import { renderWithProviders } from '@/test-utils/render';

const mockBack = jest.fn();
jest.mock('expo-router', () => ({
  router: { back: () => mockBack() },
  Redirect: ({ href }: { href: string }) => {
    const { Text } = jest.requireActual<typeof import('react-native')>('react-native');
    return <Text>{`redirect ${href}`}</Text>;
  },
}));

describe('Activity preview', () => {
  it('switches between states on sample data', async () => {
    await renderWithProviders(<DevActivityRoute />);
    expect(await screen.findByLabelText('Everything is synced')).toBeTruthy();
    expect(screen.getByLabelText('VIPER 1 moved HOS-3')).toBeTruthy();

    await fireEvent.press(screen.getByRole('button', { name: 'Needs fixing' }));
    expect(await screen.findByTestId('menu-section-Needs fixing')).toBeTruthy();
    expect(screen.getByTestId('menu-header-status').props.accessibilityLabel).toBe('Needs fixing');
  });

  it('Dismiss hides a row in the preview only', async () => {
    await renderWithProviders(<DevActivityRoute />);
    await fireEvent.press(await screen.findByRole('button', { name: 'Needs fixing' }));
    const fixing = within(await screen.findByTestId('menu-section-Needs fixing'));
    await fireEvent.press(fixing.getByRole('button', { name: 'Dismiss FRD-7' }));
    expect(within(screen.getByTestId('menu-section-Needs fixing')).queryByText('FRD-7')).toBeNull();
    // The restored copy keeps the only copy of its rows: no Dismiss.
    expect(within(screen.getByTestId('menu-section-Needs fixing')).queryByRole('button', { name: 'Dismiss Phase 2' })).toBeNull();
  });

  it('once every row is dismissed or tried again, the badge no longer says Needs fixing', async () => {
    await renderWithProviders(<DevActivityRoute />);
    await fireEvent.press(await screen.findByRole('button', { name: 'Needs fixing' }));
    const section = () => within(screen.getByTestId('menu-section-Needs fixing'));
    for (const name of [/^Dismiss Alpha/, 'Dismiss HOS-4', 'Dismiss FRD-7']) await fireEvent.press(section().getByRole('button', { name }));
    expect(screen.getByTestId('menu-header-status').props.accessibilityLabel).toBe('Needs fixing');
    await fireEvent.press(section().getByRole('button', { name: /^Try again/ }));
    expect(screen.queryByTestId('menu-section-Needs fixing')).toBeNull();
    // Its changes still wait (offline in this sample).
    expect(screen.getByTestId('menu-header-status').props.accessibilityLabel).toBe('Waiting to upload');
  });

  it.each([
    ['Not synced', 'This mission stays on this device. Sign in and start it to share it with your team.'],
    ['Starting sync', 'Fix the problems above, then start this mission to share it. Until then, it stays on this device.'],
    ['Offline', "4 changes will upload when you're back online."],
    ['Syncing stopped', /^Your team's changes stop at/],
  ])('%s: its note sits in the one block of notes, spaced like the others', async (chip, text) => {
    await renderWithProviders(<DevActivityRoute />);
    await fireEvent.press(await screen.findByRole('button', { name: chip }));
    expect(within(await screen.findByTestId('activity-notes')).getByText(text)).toBeTruthy();
  });

  it('Close goes back', async () => {
    await renderWithProviders(<DevActivityRoute />);
    await fireEvent.press(await screen.findByRole('button', { name: 'Close' }));
    expect(mockBack).toHaveBeenCalled();
  });

  it('in a release build the route only goes home', async () => {
    const g = globalThis as { __DEV__?: boolean };
    const dev = g.__DEV__;
    g.__DEV__ = false;
    try {
      await renderWithProviders(<DevActivityRoute />);
      expect(screen.getByText('redirect /')).toBeTruthy();
      expect(screen.queryByTestId('activity-preview')).toBeNull();
    } finally {
      g.__DEV__ = dev;
    }
  });
});
