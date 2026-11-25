import { renderHook } from '@testing-library/react-native';

import { makeTestContext } from '@/lib/db/test-database';

import * as seen from './seen';
import { useActivitySeen } from './use-activity-seen';

jest.mock('./seen', () => ({ startActivitySeen: jest.fn(async () => {}), markActivitySeen: jest.fn(async () => {}) }));
const start = seen.startActivitySeen as jest.Mock;
const mark = seen.markActivitySeen as jest.Mock;

beforeEach(() => jest.clearAllMocks());

describe('useActivitySeen', () => {
  it('starts the marker when the mission opens, and marks everything seen when Activity closes, not before', async () => {
    const ctx = makeTestContext({ synced: true });
    const hook = await renderHook(({ open }: { open: boolean }) => useActivitySeen(ctx, 'm1', open), { initialProps: { open: false } });
    expect(start).toHaveBeenCalledWith(ctx.db, 'm1', expect.any(Number));
    await hook.rerender({ open: true });
    expect(mark).not.toHaveBeenCalled();
    await hook.rerender({ open: false });
    expect(mark).toHaveBeenCalledTimes(1);
    expect(mark).toHaveBeenCalledWith(ctx.db, 'm1', expect.any(Number));
  });

  it('marks everything seen when the map goes with Activity open', async () => {
    const ctx = makeTestContext({ synced: true });
    const hook = await renderHook(() => useActivitySeen(ctx, 'm1', true));
    await hook.unmount();
    expect(mark).toHaveBeenCalledTimes(1);
  });

  it('does nothing on a file that does not sync', async () => {
    const ctx = makeTestContext({ synced: false });
    const hook = await renderHook(({ open }: { open: boolean }) => useActivitySeen(ctx, 'm1', open), { initialProps: { open: true } });
    await hook.rerender({ open: false });
    expect(start).not.toHaveBeenCalled();
    expect(mark).not.toHaveBeenCalled();
  });
});
