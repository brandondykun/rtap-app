import { fireEvent, screen, waitFor, within } from '@testing-library/react-native';
import * as Clipboard from 'expo-clipboard';
import { DevSettings } from 'react-native';

import { refreshMe } from '@/features/account/refresh-me';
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
jest.mock('@/features/account/refresh-me', () => ({ refreshMe: jest.fn(async () => {}) }));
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
  for (const name of ['Seed 5k', 'Reset callsign', 'Landing', 'Start test subscription', 'Copy fixtures', 'Reset to fixtures', 'Empty', 'Fresh install', 'Info toast', 'Error toast', 'Average toast', 'Hide button']) {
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

it.each(['Reset to fixtures', 'Empty'])('%s on a file that syncs is refused: its deletes would reach the server', async (label) => {
  await renderWithProviders(<MissionsDevMenu onOpenMission={jest.fn()} />, makeTestContext({ synced: true }));
  await choose(label);
  await fireEvent.press(screen.getByRole('button', { name: label === 'Empty' ? 'Empty' : 'Reset' }));
  expect(resetToFixtures).not.toHaveBeenCalled();
  expect(emptyMissions).not.toHaveBeenCalled();
  await waitFor(() => expect(useToast.getState().toast).toMatchObject({ kind: 'info', message: 'Not available while this account syncs.' }));
});

it('Fresh install asks first, then clears everything and reloads', async () => {
  await renderWithProviders(<MissionsDevMenu onOpenMission={jest.fn()} />);
  await choose('Fresh install');
  // Asked inside the dev menu's own card: no second modal opening while the first closes (iOS can't).
  expect(within(screen.getByTestId('dev-menu')).getByRole('header', { name: 'Fresh install?' })).toBeTruthy();
  expect(screen.getByText("Clears every account's missions and all app settings on this device.")).toBeTruthy();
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

it('Start test subscription asks the server, refreshes the account and says until when', async () => {
  const expires = new Date(2099, 0, 1, 14, 15);
  const fetchMock = jest.fn(async () => new Response(JSON.stringify({ plan: 'team', source: 'dev', expires_at: expires.toISOString() }), { status: 201, headers: { 'Content-Type': 'application/json' } }));
  globalThis.fetch = fetchMock as unknown as typeof fetch;
  await renderWithProviders(<MissionsDevMenu onOpenMission={jest.fn()} />);
  await choose('Start test subscription');
  await waitFor(() => expect(useToast.getState().toast).toMatchObject({ kind: 'info', message: 'Test subscription active until 14:15.', emphasis: '14:15' }));
  const req = fetchMock.mock.calls[0] as unknown as [Request];
  expect(req[0].method).toBe('POST');
  expect(req[0].url).toBe('http://api.test/api/v1/subscriptions/test/');
  expect(refreshMe).toHaveBeenCalledTimes(1);
});

it('Start test subscription says why when the server refuses', async () => {
  globalThis.fetch = jest.fn(async () => new Response(JSON.stringify({ detail: 'Not found.' }), { status: 404, headers: { 'Content-Type': 'application/json' } })) as unknown as typeof fetch;
  await renderWithProviders(<MissionsDevMenu onOpenMission={jest.fn()} />);
  await choose('Start test subscription');
  await waitFor(() => expect(useToast.getState().toast).toMatchObject({ kind: 'error' }));
  expect(refreshMe).not.toHaveBeenCalled();
});
