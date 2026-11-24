import { Text, View } from 'react-native';
import { from, map, of, switchMap } from 'rxjs';

import { useObservable } from '@/hooks/use-observable';
import { useCommandContext } from '@/lib/db/command-context-provider';
import { problemMessage, type ProblemMessage } from '@/lib/sync/problem-messages';

import { problemNames } from '../problem-toast';
import { observeItemMark, type SyncMark } from '../repository';
import { syncLimits } from '../sync-controller';
import { SyncMarkLabel } from './SyncMarkLabel';

type Status = { mark: SyncMark | null; message: ProblemMessage | null };

const NONE: Status = { mark: null, message: null };

/**
 * The item view's sync line, under its name: Synced, Waiting to upload, or Needs fixing with what happened and how to
 * fix it. Nothing on a file that doesn't sync (unless a pre-check found a problem).
 */
export function ItemSyncStatus({ itemId }: { itemId: string }) {
  const ctx = useCommandContext();
  const status = useObservable<Status>(
    () =>
      observeItemMark(ctx.db, itemId, ctx.synced).pipe(
        switchMap(({ mark, problem }) => {
          if (problem) return from(problemNames(ctx.db, problem, syncLimits())).pipe(map((names) => ({ mark, message: problemMessage(problem, names) })));
          // The same NONE as the start, so a file that doesn't sync never re-renders.
          return of(mark ? { mark, message: null } : NONE);
        }),
      ),
    NONE,
    [ctx, itemId],
  );
  if (!status.mark) return null;
  return (
    <View testID="item-sync-status" className="gap-1">
      <SyncMarkLabel mark={status.mark} size="md" />
      {status.message ? (
        <>
          <Text className="text-sm text-text">{status.message.what}</Text>
          <Text className="text-sm text-text-muted">{status.message.fix}</Text>
        </>
      ) : null}
    </View>
  );
}
