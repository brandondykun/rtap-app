import { act, renderHook, waitFor } from '@testing-library/react-native';
import type { ReactNode } from 'react';

import type { AppDb } from '@/lib/db/app-db';
import { CommandContextProvider } from '@/lib/db/command-context-provider';
import { makeTestContext } from '@/lib/db/test-database';
import { DEFAULT_ACCOUNT, useAccount } from '@/stores/account';
import { useInvitesStore } from '@/stores/invites';

import * as api from './api';
import { useInboxStamp, useInvitesFollowInbox } from './inbox';

jest.mock('./api', () => ({
  ...jest.requireActual('./api'),
  myInvites: jest.fn(async () => ({ ok: true, value: [] })),
  myRequests: jest.fn(async () => ({ ok: true, value: [] })),
}));

/** Moves the user's inbox stamp, as sync would. */
async function stamp(db: AppDb, at: string) {
  // Through the table (not sync's storage) so the app's live queries hear it, as they do a synced change.
  await db.execute('DELETE FROM inbox');
  await db.execute('INSERT INTO inbox (id, changed_at) VALUES (?, ?)', ['u-me', at]);
}

function withDb(ctx: ReturnType<typeof makeTestContext>) {
  return function WithDb({ children }: { children: ReactNode }) {
    return <CommandContextProvider value={ctx}>{children}</CommandContextProvider>;
  };
}

beforeEach(() => {
  jest.clearAllMocks();
  useAccount.setState({ ...DEFAULT_ACCOUNT, user: { id: 'u-me' } as never });
  useInvitesStore.setState({ invites: [], requests: [] });
});

describe('the inbox stamp', () => {
  it('reads the stamp sync wrote, and follows it as it moves', async () => {
    const ctx = makeTestContext({ synced: true });
    const { result } = await renderHook(() => useInboxStamp(), { wrapper: withDb(ctx) });
    await waitFor(() => expect(result.current).toBeNull());
    await act(async () => stamp(ctx.db, '2026-12-14T10:00:00Z'));
    await waitFor(() => expect(result.current).toBe('2026-12-14T10:00:00Z'));
  });

  it('fetches the invites and requests again each time it moves, and not otherwise', async () => {
    const ctx = makeTestContext({ synced: true });
    await stamp(ctx.db, '2026-12-14T10:00:00Z');
    const { result } = await renderHook(() => useInvitesFollowInbox(), { wrapper: withDb(ctx) });
    // The stamp already on the device, once read, is no news: the root fetches at launch on its own.
    await waitFor(() => expect(result.current).toBe('2026-12-14T10:00:00Z'));
    expect(api.myInvites).not.toHaveBeenCalled();
    await act(async () => stamp(ctx.db, '2026-12-14T10:05:00Z'));
    await waitFor(() => expect(api.myInvites).toHaveBeenCalledTimes(1));
    expect(api.myRequests).toHaveBeenCalledTimes(1);
  });

  it('the first stamp to arrive (none on the device before) is news too', async () => {
    const ctx = makeTestContext({ synced: true });
    const { result } = await renderHook(() => useInvitesFollowInbox(), { wrapper: withDb(ctx) });
    await waitFor(() => expect(result.current).toBeNull());
    expect(api.myInvites).not.toHaveBeenCalled();
    await act(async () => stamp(ctx.db, '2026-12-14T10:00:00Z'));
    await waitFor(() => expect(api.myInvites).toHaveBeenCalledTimes(1));
  });
});
