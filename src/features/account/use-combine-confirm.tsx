import { useRouter } from 'expo-router';
import { useCallback } from 'react';

import type { components } from '@/lib/api/schema';
import { useCommandContext } from '@/lib/db/command-context-provider';

import { askCombine } from './combine-ask';
import { missionsJoiningAccount } from './combine-missions';

type AuthResponse = components['schemas']['AuthResponse'];

/**
 * Asks before a sign-in hands the device's missions to the account (the first account on a device with missions), in
 * a sheet over the screen: `confirm` resolves true straight away when nothing would join, otherwise when the person
 * picks Add and sign in, and false on Cancel.
 */
export function useCombineConfirm(): { confirm: (res: AuthResponse) => Promise<boolean> } {
  const { db } = useCommandContext();
  const router = useRouter();
  const confirm = useCallback(
    async (res: AuthResponse) => {
      const count = await missionsJoiningAccount(db, res.user.id);
      if (count === 0) return true;
      return askCombine(router, count, res.user.email);
    },
    [db, router],
  );
  return { confirm };
}
