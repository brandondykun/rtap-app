import { useRememberedObservable } from '@/hooks/use-observable';
import { useCommandContext } from '@/lib/db/command-context-provider';

import { observeHiddenItemIds, observeRingItemIds } from './repository';

/**
 * The items hidden one by one, remembered between menus; null until first read. The map screen keeps it running
 * (`useKeepItemViewStateAtHand`), so an item's menu opens with its Hide / Show already right, never one then the other.
 */
export function useHiddenItemIds(): string[] | null {
  const ctx = useCommandContext();
  return useRememberedObservable<string[] | null>(ctx.db, 'item-view:hidden', () => observeHiddenItemIds(ctx.db), null, []);
}

/** The items showing their range ring, remembered like `useHiddenItemIds`; null until first read. */
export function useRingItemIds(): string[] | null {
  const ctx = useCommandContext();
  return useRememberedObservable<string[] | null>(ctx.db, 'item-view:rings', () => observeRingItemIds(ctx.db), null, []);
}

/** For the map screen: keeps which items are hidden and ringed current while it is open, for the menus opened over it. */
export function useKeepItemViewStateAtHand(): void {
  useHiddenItemIds();
  useRingItemIds();
}
