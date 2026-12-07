import { act, renderHook } from '@testing-library/react-native';

import { api, onRequestSucceeded } from '@/lib/api/client';
import { DEFAULT_ACCOUNT, useAccount } from '@/stores/account';
import { DEFAULT_SETTINGS, useSettings } from '@/stores/settings';
import { useSyncConnection } from '@/stores/sync-connection';

import { resetLiveDeleteBackoff } from './sharing-switch';
import { useLiveDeleteRetry } from './use-live-delete-retry';

jest.mock('@/lib/api/client', () => ({
  ...jest.requireActual('@/lib/api/client'),
  api: { DELETE: jest.fn() },
  onRequestSucceeded: jest.fn(() => () => {}),
}));
const mockDelete = api.DELETE as jest.Mock;
const mockOnSucceeded = onRequestSucceeded as jest.Mock;

const user = {
  id: '6f1c1f9e-6b3c-4c8e-9f27-2d6f0c0a1b2c',
  email: 'viper1@ridgeline.team',
  email_confirmed: true,
  public_id: 'VPR123',
  date_joined: '2026-11-19T00:00:00Z',
  subscription: null,
  subscription_ended_at: null, op_passes: [],
  live_locations: true, max_hosted_missions: 100,
};
const ok = () => ({ data: undefined, response: new Response(null, { status: 204 }) });
const flush = () => act(async () => {});
/** What the API client calls after a signed-in request succeeds. */
const requestSucceeded = () => act(async () => mockOnSucceeded.mock.calls.at(-1)?.[0]());

beforeEach(() => {
  resetLiveDeleteBackoff();
  mockDelete.mockReset().mockResolvedValue(ok());
  mockOnSucceeded.mockClear();
  useSettings.setState(DEFAULT_SETTINGS);
  useAccount.setState({ ...DEFAULT_ACCOUNT, user });
  useSyncConnection.setState({ connected: false });
});

describe('useLiveDeleteRetry (no map open)', () => {
  it('runs an owed DELETE once a signed-in request succeeds', async () => {
    await renderHook(() => useLiveDeleteRetry());
    useSettings.setState({ liveDeletePending: true });
    await requestSucceeded();
    expect(mockDelete).toHaveBeenCalledWith('/api/v1/live/position/');
    expect(useSettings.getState().liveDeletePending).toBe(false);
  });

  it('runs an owed DELETE when the sync connection comes up', async () => {
    await renderHook(() => useLiveDeleteRetry());
    useSettings.setState({ liveDeletePending: true });
    await act(async () => useSyncConnection.setState({ connected: true }));
    await flush();
    expect(mockDelete).toHaveBeenCalledTimes(1);
    expect(useSettings.getState().liveDeletePending).toBe(false);
    // Staying connected isn't a new signal.
    useSettings.setState({ liveDeletePending: true });
    await act(async () => useSyncConnection.setState({ connected: true }));
    expect(mockDelete).toHaveBeenCalledTimes(1);
  });

  it('sends nothing when no DELETE is owed', async () => {
    await renderHook(() => useLiveDeleteRetry());
    await requestSucceeded();
    await act(async () => useSyncConnection.setState({ connected: true }));
    expect(mockDelete).not.toHaveBeenCalled();
  });

  it('stops listening once unmounted', async () => {
    const stop = jest.fn();
    mockOnSucceeded.mockReturnValueOnce(stop);
    const hook = await renderHook(() => useLiveDeleteRetry());
    await hook.unmount();
    expect(stop).toHaveBeenCalled();
    useSettings.setState({ liveDeletePending: true });
    await act(async () => useSyncConnection.setState({ connected: true }));
    expect(mockDelete).not.toHaveBeenCalled();
  });
});
