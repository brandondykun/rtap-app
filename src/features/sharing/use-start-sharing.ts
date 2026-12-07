import { useRouter } from 'expo-router';
import { useCallback, useState } from 'react';

import { useCommandContext } from '@/lib/db/command-context-provider';
import { useAccount } from '@/stores/account';
import { useToast } from '@/stores/toast';

import { coverOf, startPlan } from './cover';
import { overSeatsLine, sharingMessage, sharingStarted } from './messages';
import { useSharingAnswers } from './sharing-answers';
import { canStart, startMission } from './start-mission';

const SIGN_IN = { pathname: '/account/sign-in', params: { from: 'menu' } } as const;

/**
 * Start sharing a mission from anywhere (a Missions card's ⋯, back from Plans), the way Team's
 * Start sharing does: signed out, Sign in; nothing to share it with, a sheet saying so with See plans (Plans comes back
 * and starts it once bought);
 * a pass that could cover it, Start with… to pick (a pass is only used on purpose); too many players, says so. Otherwise
 * it starts, and a toast says what to do next (or why it didn't).
 */
export function useStartSharing() {
  const ctx = useCommandContext();
  const router = useRouter();
  const [busy, setBusy] = useState<string | null>(null);

  const start = useCallback(
    async (missionId: string, opts: { name: string; players: number; seats?: number | null }) => {
      const user = useAccount.getState().user;
      const now = Date.now();
      if (!user) return router.push(SIGN_IN);
      const planNeeded = () => router.push({ pathname: '/team/plan-needed/[missionId]', params: { missionId, name: opts.name } });
      if (!canStart(user, missionId, now)) return planNeeded();
      const plan = startPlan(coverOf(user, missionId, now), opts.players);
      if (plan.kind === 'choose') {
        return router.push({
          pathname: '/team/cover/[missionId]',
          params: { missionId, mode: 'start', players: String(opts.players), seats: String(opts.seats ?? 0) },
        });
      }
      if (plan.kind === 'over') return useToast.getState().show(overSeatsLine(plan.players, plan.seats));
      setBusy(missionId);
      try {
        const r = await startMission(ctx, missionId);
        if (r.ok) {
          useSharingAnswers.getState().publish(missionId, r.value);
          useToast.getState().show(sharingStarted(opts.name), 'info');
        } else if (r.error.code === 'no_entitlement') {
          planNeeded();
        } else {
          useToast.getState().show(sharingMessage(r.error, 'start'));
        }
      } catch (error) {
        console.error('[sharing] start', error);
        useToast.getState().show(sharingMessage({ code: 'unknown', message: '' }, 'start'));
      } finally {
        setBusy(null);
      }
    },
    [ctx, router],
  );

  return { start, busy };
}
