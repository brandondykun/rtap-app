import { act, renderHook, waitFor } from '@testing-library/react-native';
import type { ReactNode } from 'react';

import { CommandContextProvider } from '@/lib/db/command-context-provider';
import { makeTestContext } from '@/lib/db/test-database';

import * as api from './api';
import { useInboxStamp } from './inbox';
import { useTeamLists } from './team-data';

jest.mock('./api', () => ({
  ...jest.requireActual('./api'),
  listJoinRequests: jest.fn(async () => ({ ok: true, value: [{ id: 'r1', callsign: 'HAWK' }] })),
  listMissionInvites: jest.fn(async () => ({ ok: true, value: [{ id: 'i1', callsign: 'RAVEN' }] })),
}));

beforeEach(() => jest.clearAllMocks());

/** Team's lists over a synced file, and a way to move the user's inbox stamp as sync does. */
async function teamLists(approver = true) {
  const ctx = makeTestContext({ synced: true });
  const wrapper = ({ children }: { children: ReactNode }) => <CommandContextProvider value={ctx}>{children}</CommandContextProvider>;
  let renders = 0;
  const view = await renderHook(
    ({ approver: a }: { approver: boolean }) => {
      renders += 1;
      // The stamp as read beside the lists' own watch (started after it), so a test can wait for the first read.
      return { ...useTeamLists('m1', a), stamp: useInboxStamp() };
    },
    { wrapper, initialProps: { approver } },
  );
  await waitFor(() => expect(view.result.current.stamp).toBeNull());
  const stamp = (at: string) =>
    act(async () => {
      // Through the table (not sync's storage) so the app's live queries hear it, as they do a synced change.
      await ctx.db.execute('DELETE FROM inbox');
      await ctx.db.execute('INSERT INTO inbox (id, changed_at) VALUES (?, ?)', ['u-me', at]);
    });
  return { ...view, stamp, renders: () => renders };
}

describe('useTeamLists', () => {
  it('fetches again when the inbox stamp moves: a change shows', async () => {
    const { result, stamp } = await teamLists();
    await waitFor(() => expect(result.current.requests).toHaveLength(1));
    jest.mocked(api.listJoinRequests).mockResolvedValueOnce({ ok: true, value: [] } as never);
    await stamp('2026-12-14T10:00:00Z');
    await waitFor(() => expect(result.current.requests).toHaveLength(0));
  });

  it('a fetch that brings back the same lists keeps them as they were (nothing on screen is redrawn)', async () => {
    const { result, stamp, renders } = await teamLists();
    await waitFor(() => expect(result.current.requests).toHaveLength(1));
    await waitFor(() => expect(api.listJoinRequests).toHaveBeenCalledTimes(1));
    const { requests, invites } = result.current;
    const before = renders();
    // Moving the stamp redraws once for the stamp itself; the lists stay the same objects.
    await stamp('2026-12-14T10:00:00Z');
    await waitFor(() => expect(api.listJoinRequests).toHaveBeenCalledTimes(2));
    await act(async () => {});
    expect(result.current.requests).toBe(requests);
    expect(result.current.invites).toBe(invites);
    expect(renders() - before).toBeLessThanOrEqual(2);
  });

  it('not an approver: nothing is fetched, stamp or not', async () => {
    const { stamp } = await teamLists(false);
    await stamp('2026-12-14T10:00:00Z');
    expect(api.listJoinRequests).not.toHaveBeenCalled();
  });
});
