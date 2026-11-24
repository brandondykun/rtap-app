import { useCallback, useState, type ReactNode } from 'react';

import { ConfirmDialog } from '@/components/ui/ConfirmDialog';
import type { components } from '@/lib/api/schema';
import { useCommandContext } from '@/lib/db/command-context-provider';

import { COMBINE_CONFIRM, COMBINE_TITLE, combineMessage, missionsJoiningAccount } from './combine-missions';

type AuthResponse = components['schemas']['AuthResponse'];

type Asking = { count: number; email: string; resolve: (yes: boolean) => void };

/**
 * Asks before a sign-in hands the phone's missions to the account (the first account on a phone with missions):
 * `confirm` resolves true straight away when nothing would join, otherwise when the person picks Add and sign in, and
 * false on Cancel. Render `dialog` in the screen.
 */
export function useCombineConfirm(): { confirm: (res: AuthResponse) => Promise<boolean>; dialog: ReactNode } {
  const { db } = useCommandContext();
  const [asking, setAsking] = useState<Asking | null>(null);

  const confirm = useCallback(
    async (res: AuthResponse) => {
      const count = await missionsJoiningAccount(db, res.user.id);
      if (count === 0) return true;
      return new Promise<boolean>((resolve) => setAsking({ count, email: res.user.email, resolve }));
    },
    [db],
  );

  const answer = (yes: boolean) => {
    asking?.resolve(yes);
    setAsking(null);
  };

  const dialog = (
    <ConfirmDialog
      visible={asking !== null}
      tone="accent"
      title={COMBINE_TITLE}
      message={asking ? combineMessage(asking.count, asking.email) : ''}
      confirmLabel={COMBINE_CONFIRM}
      onConfirm={() => answer(true)}
      onCancel={() => answer(false)}
    />
  );
  return { confirm, dialog };
}
