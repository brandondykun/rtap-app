import { fireEvent, screen, waitFor } from '@testing-library/react-native';

import { useToast } from '@/stores/toast';
import { renderWithProviders } from '@/test-utils/render';

import { TeamDevMenu } from './TeamDevMenu';

const M = '01111111-1111-4111-8111-111111111111';
const sharing = (extra: Record<string, unknown> = {}) => ({
  state: 'running',
  running: true,
  started_at: null,
  ended_at: null,
  runs_until: null,
  players: 2,
  seats: 9,
  op_pass_expires_at: null,
  op_pass_plan: null,
  op_pass_ends_sharing: false,
  ...extra,
});
const answer = (status: number, body?: unknown) =>
  jest.fn(async () => new Response(body === undefined ? null : JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } }));
const sent = (fetchMock: jest.Mock) => (fetchMock.mock.calls[0] as unknown as [Request])[0];

beforeEach(() => {
  useToast.setState({ toast: null });
});

async function choose(label: string) {
  await fireEvent.press(screen.getByRole('button', { name: 'Developer menu' }));
  await fireEvent.press(screen.getByRole('button', { name: label }));
}

it('offers Make idle, filling the seats (full, one over) and removing the placeholders', async () => {
  await renderWithProviders(<TeamDevMenu missionId={M} status={sharing() as never} />);
  await fireEvent.press(screen.getByRole('button', { name: 'Developer menu' }));
  for (const name of ['Make idle (24 h unused)', 'Fill seats: 9 (full)', 'Fill seats: 10 (one over)', 'Remove placeholder members']) {
    expect(screen.getByRole('button', { name })).toBeTruthy();
  }
});

it('Make idle asks the server and shows its answer', async () => {
  const fetchMock = answer(200, sharing({ state: 'idle', running: false }));
  globalThis.fetch = fetchMock as unknown as typeof fetch;
  await renderWithProviders(<TeamDevMenu missionId={M} status={sharing() as never} />);
  await choose('Make idle (24 h unused)');
  await waitFor(() => expect(useToast.getState().toast?.message).toBe('Made idle: idle.'));
  expect(sent(fetchMock).url).toBe(`http://api.test/api/v1/missions/${M}/dev/idle/`);
});

it('Fill seats one over sends the plan plus one', async () => {
  const fetchMock = answer(200, sharing({ players: 10 }));
  globalThis.fetch = fetchMock as unknown as typeof fetch;
  await renderWithProviders(<TeamDevMenu missionId={M} status={sharing() as never} />);
  await choose('Fill seats: 10 (one over)');
  await waitFor(() => expect(useToast.getState().toast?.message).toBe('Members: 10 / 9.'));
  expect(await sent(fetchMock).json()).toEqual({ players: 10 });
});

it('says why when the server refuses (test grants off)', async () => {
  globalThis.fetch = answer(404, { code: 'not_found', detail: 'Not found.' }) as unknown as typeof fetch;
  await renderWithProviders(<TeamDevMenu missionId={M} status={sharing() as never} />);
  await choose('Remove placeholder members');
  await waitFor(() => expect(useToast.getState().toast?.kind).toBe('error'));
});
