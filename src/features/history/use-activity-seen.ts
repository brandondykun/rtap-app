import { useEffect } from 'react';

import type { CommandContext } from '@/lib/db/command-context';

import { markActivitySeen, startActivitySeen } from './seen';

const logError = (error: unknown) => console.error('[history] seen marker failed', error);

/**
 * Keeps what's been seen of the mission's Activity, on a file that syncs: the first time the mission is opened here its
 * history so far counts as seen, and everything is seen once Activity closes (closed, or the map left while it was
 * open). Not while it's open, nor while an item opened from it is on top: its new rows keep their marks until then.
 */
export function useActivitySeen(ctx: CommandContext, missionId: string, activityOpen: boolean): void {
  useEffect(() => {
    if (ctx.synced) void startActivitySeen(ctx.db, missionId, Date.now()).catch(logError);
  }, [ctx, missionId]);

  // Runs out (its cleanup) when Activity closes or the map goes with it open.
  useEffect(() => {
    if (!ctx.synced || !activityOpen) return;
    return () => void markActivitySeen(ctx.db, missionId, Date.now()).catch(logError);
  }, [ctx, missionId, activityOpen]);
}
