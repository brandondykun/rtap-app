import { fireEvent, screen, waitFor, within } from '@testing-library/react-native';
import * as Clipboard from 'expo-clipboard';
import { DevSettings } from 'react-native';

import { createMission } from '@/features/missions/commands';
import { makeTestContext } from '@/lib/db/test-database';
import { useToast } from '@/stores/toast';
import { renderWithProviders } from '@/test-utils/render';

import { emptyMissions, resetToFixtures } from './commands';
import { parseFixture } from './fixtures';
import fixtureFile from './fixtures/missions.json';
import { freshInstall } from './fresh-install';
import { MissionsDevMenu } from './MissionsDevMenu';

jest.mock('expo-router', () => ({ useRouter: () => ({ push: jest.fn() }) }));
jest.mock('expo-clipboard', () => ({ setStringAsync: jest.fn(async () => true) }));
jest.mock('./commands', () => ({
  ...jest.requireActual('./commands'),
  resetToFixtures: jest.fn(async () => ({ ok: true, value: { missions: 0, mapItems: 0 } })),
  emptyMissions: jest.fn(async () => ({ ok: true, value: { missions: 0, mapItems: 0 } })),
}));
jest.mock('./fresh-install', () => ({ freshInstall: jest.fn(async () => ({ failed: [] })) }));

jest.mock('react-native/Libraries/Utilities/DevSettings', () => ({ __esModule: true, default: { reload: jest.fn(), addMenuItem: jest.fn() } }));
const reload = jest.mocked(DevSettings.reload);

beforeEach(() => {
  jest.clearAllMocks();
  useToast.setState({ toast: null });
});

async function choose(label: string) {
  await fireEvent.press(screen.getByRole('button', { name: 'Developer menu' }));
  await fireEvent.press(screen.getByRole('button', { name: label }));
}

it('keeps the existing actions and adds the fixture ones', async () => {
  await renderWithProviders(<MissionsDevMenu onOpenMission={jest.fn()} />);
  await fireEvent.press(screen.getByRole('button', { name: 'Developer menu' }));
  for (const name of ['Seed 5k', 'Reset callsign', 'Landing', 'Copy fixtures', 'Reset to fixtures', 'Empty', 'Fresh install', 'Info toast', 'Error toast', 'Average toast', 'Hide button']) {
    expect(screen.getByRole('button', { name })).toBeTruthy();
  }
});

it('Copy fixtures copies the open account as fixture JSON and says how much', async () => {
  const ctx = makeTestContext();
  await createMission(ctx, { name: 'Alpha' });
  await renderWithProviders(<MissionsDevMenu onOpenMission={jest.fn()} />, ctx);
  await choose('Copy fixtures');
  await waitFor(() => expect(Clipboard.setStringAsync).toHaveBeenCalledTimes(1));
  const copied = JSON.parse(jest.mocked(Clipboard.setStringAsync).mock.calls[0][0]);
  expect(copied.missions).toEqual([expect.objectContaining({ name: 'Alpha', created_by: 'fixture' })]);
  expect(useToast.getState().toast).toMatchObject({ kind: 'info', message: 'Copied fixtures: 1 mission, 0 items' });
});

it('Reset to fixtures asks first, then replaces the missions with the bundled fixtures', async () => {
  await renderWithProviders(<MissionsDevMenu onOpenMission={jest.fn()} />);
  await choose('Reset to fixtures');
  expect(screen.getByText("Replaces this account's missions with the fixtures.")).toBeTruthy();
  expect(resetToFixtures).not.toHaveBeenCalled();
  await fireEvent.press(screen.getByRole('button', { name: 'Reset' }));
  expect(resetToFixtures).toHaveBeenCalledWith(expect.anything(), parseFixture(fixtureFile));
  await waitFor(() => expect(useToast.getState().toast).toMatchObject({ kind: 'info' }));
});

it('Empty asks first; Cancel does nothing', async () => {
  await renderWithProviders(<MissionsDevMenu onOpenMission={jest.fn()} />);
  await choose('Empty');
  expect(screen.getByText("Deletes this account's missions.")).toBeTruthy();
  await fireEvent.press(screen.getByRole('button', { name: 'Cancel' }));
  expect(emptyMissions).not.toHaveBeenCalled();
  await choose('Empty');
  await fireEvent.press(screen.getByRole('button', { name: 'Empty' }));
  expect(emptyMissions).toHaveBeenCalledTimes(1);
});

it('Fresh install asks first, then clears everything and reloads', async () => {
  await renderWithProviders(<MissionsDevMenu onOpenMission={jest.fn()} />);
  await choose('Fresh install');
  // Asked inside the dev menu's own card: no second modal opening while the first closes (iOS can't).
  expect(within(screen.getByTestId('dev-menu')).getByRole('header', { name: 'Fresh install?' })).toBeTruthy();
  expect(screen.getByText("Clears every account's missions and all app settings on this phone.")).toBeTruthy();
  expect(freshInstall).not.toHaveBeenCalled();
  await fireEvent.press(screen.getByRole('button', { name: 'Erase' }));
  await waitFor(() => expect(reload).toHaveBeenCalledTimes(1));
  expect(freshInstall).toHaveBeenCalledTimes(1);
});

it.each([
  ['Info toast', { kind: 'info', sticky: false, durationMs: 10_000 }],
  ['Error toast', { kind: 'error', sticky: false, durationMs: 10_000, detail: expect.any(String) }],
  ['Average toast', { kind: 'average', sticky: false, durationMs: 10_000, title: 'HOLD STILL' }],
])('%s shows an example of that kind for 10 seconds', async (label, expected) => {
  await renderWithProviders(<MissionsDevMenu onOpenMission={jest.fn()} />);
  await choose(label);
  expect(useToast.getState().toast).toMatchObject(expected);
});
