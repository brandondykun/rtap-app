import { act, renderHook, waitFor } from '@testing-library/react-native';

import * as api from './api';
import { TEAM_REFRESH_MS, useTeamLists } from './team-data';

jest.mock('./api', () => ({
  ...jest.requireActual('./api'),
  listJoinRequests: jest.fn(async () => ({ ok: true, value: [{ id: 'r1', callsign: 'HAWK' }] })),
  listMissionInvites: jest.fn(async () => ({ ok: true, value: [{ id: 'i1', callsign: 'RAVEN' }] })),
}));

beforeEach(() => jest.clearAllMocks());

describe('useTeamLists', () => {
  it('a timed refresh that brings back the same lists keeps them as they were (nothing on screen is redrawn)', async () => {
    jest.useFakeTimers({ doNotFake: ['nextTick', 'setImmediate'] });
    try {
      let renders = 0;
      const { result } = await renderHook(() => {
        renders += 1;
        return useTeamLists('m1', true);
      });
      await waitFor(() => expect(result.current.requests).toHaveLength(1));
      const { requests, invites } = result.current;
      const before = renders;
      await act(async () => jest.advanceTimersByTime(TEAM_REFRESH_MS));
      await waitFor(() => expect(api.listJoinRequests).toHaveBeenCalledTimes(2));
      expect(result.current.requests).toBe(requests);
      expect(result.current.invites).toBe(invites);
      expect(renders).toBe(before);
    } finally {
      jest.useRealTimers();
    }
  });

  it('a timed refresh that brings back a change shows it', async () => {
    jest.useFakeTimers({ doNotFake: ['nextTick', 'setImmediate'] });
    try {
      const { result } = await renderHook(() => useTeamLists('m1', true));
      await waitFor(() => expect(result.current.requests).toHaveLength(1));
      jest.mocked(api.listJoinRequests).mockResolvedValueOnce({ ok: true, value: [] } as never);
      await act(async () => jest.advanceTimersByTime(TEAM_REFRESH_MS));
      await waitFor(() => expect(result.current.requests).toHaveLength(0));
    } finally {
      jest.useRealTimers();
    }
  });
});
