import { fireEvent, screen, waitFor, within } from '@testing-library/react-native';
import * as Clipboard from 'expo-clipboard';
import { DevSettings } from 'react-native';

import { refreshMe } from '@/features/account/refresh-me';
import { createMission } from '@/features/missions/commands';
import { makeTestContext } from '@/lib/db/test-database';
import { DEFAULT_ACCOUNT, useAccount } from '@/stores/account';
import { useLocationSharing } from '@/stores/location-sharing';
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
  useAccount.setState(DEFAULT_ACCOUNT);
});

async function openMenu() {
  await fireEvent.press(screen.getByRole('button', { name: 'Developer menu' }));
}

async function choose(label: string) {
  await openMenu();
  await fireEvent.press(screen.getByRole('button', { name: label }));
}

it('keeps the existing actions and adds the fixture ones', async () => {
  await renderWithProviders(<MissionsDevMenu onOpenMission={jest.fn()} />);
  await fireEvent.press(screen.getByRole('button', { name: 'Developer menu' }));
  for (const name of ['Seed 5k', 'Reset callsign', 'Landing', 'Test subscription: Off (on)', 'Copy fixtures', 'Reset to fixtures', 'Empty', 'Fresh install', 'Info toast', 'Error toast', 'Average toast', 'Hide button']) {
    expect(screen.getByRole('button', { name })).toBeTruthy();
  }
});

it('Show background sharing sheet again lets the sheet be asked again', async () => {
  useLocationSharing.setState({ askedForAlways: true });
  await renderWithProviders(<MissionsDevMenu onOpenMission={jest.fn()} />);
  await choose('Show background sharing sheet again');
  expect(useLocationSharing.getState().askedForAlways).toBe(false);
  expect(useToast.getState().toast?.message).toBe("It shows on a running shared mission's map when location is set to While Using.");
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

const answer = (status: number, body?: unknown) =>
  jest.fn(async () => new Response(body === undefined ? null : JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } }));

type TestSub = { source: 'admin' | 'dev'; plan?: 'squad' | 'platoon' | 'company' | 'battalion' };

function signedInWith(subscription: TestSub | null, devPasses = 0) {
  useAccount.setState({
    user: {
      id: 'u1',
      email: 'viper1@ridgeline.team',
      email_confirmed: true,
      needs_terms: false,
      public_id: 'VPR123',
      preferred_callsign: 'VIPER 1',
      date_joined: '2026-11-01T00:00:00Z',
      subscription: subscription && {
        plan: subscription.plan ?? 'battalion',
        source: subscription.source,
        expires_at: new Date(Date.now() + 3600_000).toISOString(),
        seats: 300,
        period: null,
      },
      subscription_ended_at: null,
      op_passes: Array.from({ length: devPasses }, (_, i) => ({ id: `p${i}`, plan: 'squad' as const, source: 'dev' as const, created_at: '2026-11-01T00:00:00Z', seats: 9, mission: null, expires_at: null })),
      live_locations: false, max_hosted_missions: 100,
    },
  });
}

const sent = (fetchMock: jest.Mock, call = 0) => (fetchMock.mock.calls[call] as unknown as [Request])[0];

it('lists each test subscription tier and Off, marking the one on', async () => {
  signedInWith({ source: 'dev', plan: 'platoon' });
  await renderWithProviders(<MissionsDevMenu onOpenMission={jest.fn()} />);
  await openMenu();
  for (const name of ['Test subscription: Off', 'Test subscription: Squad', 'Test subscription: Platoon (on)', 'Test subscription: Company', 'Test subscription: Battalion']) {
    expect(screen.getByRole('button', { name })).toBeTruthy();
  }
});

it('a tier row turns that tier on straight away, refreshes the account and says so', async () => {
  const fetchMock = answer(201, { plan: 'company', source: 'dev', expires_at: '2036-11-24T00:00:00Z', seats: 120 });
  globalThis.fetch = fetchMock as unknown as typeof fetch;
  signedInWith({ source: 'dev', plan: 'battalion' });
  await renderWithProviders(<MissionsDevMenu onOpenMission={jest.fn()} />);
  await choose('Test subscription: Company');
  await waitFor(() => expect(useToast.getState().toast).toMatchObject({ kind: 'info', message: 'Test subscription on: Company, 120 members.' }));
  const req = sent(fetchMock);
  expect(req.method).toBe('POST');
  expect(req.url).toBe('http://api.test/api/v1/subscriptions/test/');
  expect(await req.json()).toEqual({ plan: 'company' });
  expect(refreshMe).toHaveBeenCalledTimes(1);
});

it('Off turns it off, refreshes the account and says syncing stops', async () => {
  const fetchMock = answer(204);
  globalThis.fetch = fetchMock as unknown as typeof fetch;
  signedInWith({ source: 'dev', plan: 'battalion' });
  await renderWithProviders(<MissionsDevMenu onOpenMission={jest.fn()} />);
  await choose('Test subscription: Off');
  await waitFor(() => expect(useToast.getState().toast).toMatchObject({ kind: 'info', message: 'Test subscription off. Syncing stops.' }));
  const req = sent(fetchMock);
  expect(req.method).toBe('DELETE');
  expect(req.url).toBe('http://api.test/api/v1/subscriptions/test/');
  expect(refreshMe).toHaveBeenCalledTimes(1);
});

it('an admin subscription shows Off: it is not the test one', async () => {
  signedInWith({ source: 'admin' });
  await renderWithProviders(<MissionsDevMenu onOpenMission={jest.fn()} />);
  await openMenu();
  expect(screen.getByText('Test subscription: Off (on)')).toBeTruthy();
});

it('end in 1 min asks for a one-minute grant on the same tier', async () => {
  const fetchMock = answer(201, { plan: 'platoon', source: 'dev', expires_at: '2026-11-24T00:01:00Z', seats: 30 });
  globalThis.fetch = fetchMock as unknown as typeof fetch;
  signedInWith({ source: 'dev', plan: 'platoon' });
  await renderWithProviders(<MissionsDevMenu onOpenMission={jest.fn()} />);
  await choose('Test subscription: end in 1 min');
  expect(await sent(fetchMock).json()).toEqual({ plan: 'platoon', minutes: 1 });
  await waitFor(() => expect(useToast.getState().toast).toMatchObject({ message: 'Test subscription on: Platoon, ending in 1 minute.' }));
});

it('Add test Op Pass has a row per pass tier, and adds the one picked', async () => {
  const fetchMock = answer(201, { id: 'p1', plan: 'platoon', source: 'dev', created_at: '2026-11-24T00:00:00Z', seats: 30 });
  globalThis.fetch = fetchMock as unknown as typeof fetch;
  signedInWith(null);
  await renderWithProviders(<MissionsDevMenu onOpenMission={jest.fn()} />);
  await openMenu();
  for (const tier of ['Squad', 'Platoon', 'Company']) expect(screen.getByRole('button', { name: `Add test Op Pass: ${tier}` })).toBeTruthy();
  await fireEvent.press(screen.getByRole('button', { name: 'Add test Op Pass: Platoon' }));
  await waitFor(() => expect(useToast.getState().toast?.message).toBe('Added an unused Platoon test Op Pass.'));
  const req = sent(fetchMock);
  expect(req.url).toBe('http://api.test/api/v1/subscriptions/test/pass/');
  expect(await req.json()).toEqual({ plan: 'platoon' });
  expect(refreshMe).toHaveBeenCalledTimes(1);
});

it('Remove test Op Passes is hidden without test passes', async () => {
  signedInWith(null);
  await renderWithProviders(<MissionsDevMenu onOpenMission={jest.fn()} />);
  await openMenu();
  expect(screen.queryByText(/Remove test Op Passes/)).toBeNull();
});

it('Remove test Op Passes removes them', async () => {
  const fetchMock = answer(204);
  globalThis.fetch = fetchMock as unknown as typeof fetch;
  signedInWith(null, 2);
  await renderWithProviders(<MissionsDevMenu onOpenMission={jest.fn()} />);
  await choose('Remove test Op Passes (2)');
  expect(sent(fetchMock).method).toBe('DELETE');
  expect(sent(fetchMock).url).toBe('http://api.test/api/v1/subscriptions/test/pass/');
});

it('Test subscription says why when the server refuses', async () => {
  globalThis.fetch = answer(404, { detail: 'Not found.' }) as unknown as typeof fetch;
  await renderWithProviders(<MissionsDevMenu onOpenMission={jest.fn()} />);
  await choose('Test subscription: Squad');
  await waitFor(() => expect(useToast.getState().toast).toMatchObject({ kind: 'error' }));
  expect(refreshMe).not.toHaveBeenCalled();
});

it('Remove unpaid missions now runs the sweep and says so', async () => {
  const fetchMock = answer(204);
  globalThis.fetch = fetchMock as unknown as typeof fetch;
  signedInWith(null);
  await renderWithProviders(<MissionsDevMenu onOpenMission={jest.fn()} />);
  await choose('Remove unpaid missions now');
  await waitFor(() => expect(useToast.getState().toast?.message).toBe('Removed unpaid missions from the server. Each device keeps its own copy once it syncs.'));
  expect(sent(fetchMock).method).toBe('POST');
  expect(sent(fetchMock).url).toBe('http://api.test/api/v1/missions/dev/sweep/');
});

it('Remove unpaid missions now says why when the server refuses', async () => {
  globalThis.fetch = answer(404, { detail: 'Not found.' }) as unknown as typeof fetch;
  signedInWith(null);
  await renderWithProviders(<MissionsDevMenu onOpenMission={jest.fn()} />);
  await choose('Remove unpaid missions now');
  await waitFor(() => expect(useToast.getState().toast).toMatchObject({ kind: 'error' }));
});
