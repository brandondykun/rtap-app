import * as Clipboard from 'expo-clipboard';
import { useRouter } from 'expo-router';
import { useRef } from 'react';
import { DevSettings } from 'react-native';

import { refreshMe } from '@/features/account/refresh-me';
import { type Plan, PLAN_NAMES } from '@/features/account/subscription';
import { request } from '@/features/account/request';
import { notifyInfo } from '@/features/feedback/feedback';
import { AVERAGE_START_MESSAGE, AVERAGE_START_TITLE } from '@/features/location/average-actions';
import { api } from '@/lib/api/client';
import { failureMessage } from '@/lib/api/errors';
import { useCommandContext } from '@/lib/db/command-context-provider';
import { useAccount } from '@/stores/account';
import { useProfile } from '@/stores/profile';
import { useToast } from '@/stores/toast';

import { emptyMissions, PERF_SEED_COUNT, resetToFixtures, seedPerformanceMission } from './commands';
import { DevMenu } from './DevMenu';
import { fixtureSummary, formatFixture, parseFixture, toFixture } from './fixtures';
import fixtureFile from './fixtures/missions.json';
import { freshInstall } from './fresh-install';
import { readFixtureTables } from './repository';

const NOT_WHILE_SYNCED = 'Not available while this account syncs.';

/** The test subscription's tiers in the order the dev menu steps through them; Off comes after the last. */
const TEST_PLANS: readonly Plan[] = ['squad', 'platoon', 'company', 'battalion'];

/** The tier after `current` (Squad after Off), or null (Off) after Battalion. */
export function nextTestPlan(current: Plan | null): Plan | null {
  if (current === null) return TEST_PLANS[0];
  return TEST_PLANS[TEST_PLANS.indexOf(current) + 1] ?? null;
}

/** How long the example toasts show: long enough to look them over. */
const EXAMPLE_TOAST_MS = 10_000;

/**
 * Development builds only (MissionsScreen renders it under `__DEV__`): the missions screen's developer actions. The
 * ones that delete data ask first.
 */
export function MissionsDevMenu({ onOpenMission }: { onOpenMission: (missionId: string) => void }) {
  const ctx = useCommandContext();
  const router = useRouter();
  const busy = useRef(false);
  const user = useAccount((s) => s.user);
  // /me only gives an active subscription; turning the test one off ends it on the server, then refreshes /me.
  const testPlan = user?.subscription?.source === 'dev' ? user.subscription.plan : null;
  const testPasses = (user?.op_passes ?? []).filter((p) => p.source === 'dev').length;
  const toast = (message: string, kind: 'info' | 'error' = 'info') => useToast.getState().show(message, kind);

  /** Runs one action at a time; a second tap while one runs does nothing. */
  const once = async (job: () => Promise<void>) => {
    if (busy.current) return;
    busy.current = true;
    try {
      await job();
    } catch (error) {
      toast(`Failed: ${String(error)}`, 'error');
    } finally {
      busy.current = false;
    }
  };

  const seed = () =>
    once(async () => {
      const result = await seedPerformanceMission(ctx, { count: PERF_SEED_COUNT });
      if (result.ok) onOpenMission(result.value.missionId);
    });

  const copyFixtures = () =>
    once(async () => {
      const fixture = toFixture(await readFixtureTables(ctx.db), Date.now());
      await Clipboard.setStringAsync(formatFixture(fixture));
      toast(`Copied fixtures: ${fixtureSummary(fixture)}`);
    });

  /** Empty and Reset delete every row through the open file: on a file that syncs, those deletes would reach the server. */
  const refusedWhileSynced = () => {
    if (ctx.synced) toast(NOT_WHILE_SYNCED);
    return ctx.synced;
  };

  const reset = async () => {
    if (refusedWhileSynced()) return;
    const fixture = parseFixture(fixtureFile);
    if (!fixture) return toast('fixtures/missions.json is not a fixture file', 'error');
    const result = await resetToFixtures(ctx, fixture);
    toast(result.ok ? `Reset to fixtures: ${fixtureSummary(fixture)}` : `Reset failed: ${result.message}`, result.ok ? 'info' : 'error');
  };

  const empty = async () => {
    if (refusedWhileSynced()) return;
    const result = await emptyMissions(ctx);
    toast(result.ok ? "Emptied this account's missions" : `Empty failed: ${result.message}`, result.ok ? 'info' : 'error');
  };

  /** Steps the test subscription to the next tier, Off after Battalion (only where the server allows them), then refreshes the account. */
  const nextTestSubscription = async () => {
    const next = nextTestPlan(testPlan);
    if (next === null) {
      const result = await request(() => api.DELETE('/api/v1/subscriptions/test/'));
      if ('failure' in result) return toast(failureMessage(result.failure), 'error');
      await refreshMe();
      return notifyInfo('Test subscription off. Syncing stops.');
    }
    const result = await request(() => api.POST('/api/v1/subscriptions/test/', { body: { plan: next } }));
    if ('failure' in result) return toast(failureMessage(result.failure), 'error');
    await refreshMe();
    notifyInfo(`Test subscription on: ${PLAN_NAMES[result.data.plan]}, ${result.data.seats} players.`);
  };

  /** A test subscription on the same tier (Squad when none) that ends in a minute: to watch a lapse happen. */
  const lapseSoon = async () => {
    const plan = testPlan ?? 'squad';
    const result = await request(() => api.POST('/api/v1/subscriptions/test/', { body: { plan, minutes: 1 } }));
    if ('failure' in result) return toast(failureMessage(result.failure), 'error');
    await refreshMe();
    notifyInfo(`Test subscription on: ${PLAN_NAMES[plan]}, ending in 1 minute.`);
  };

  const addTestPass = async () => {
    const result = await request(() => api.POST('/api/v1/subscriptions/test/pass/', { body: { plan: 'squad' } }));
    if ('failure' in result) return toast(failureMessage(result.failure), 'error');
    await refreshMe();
    notifyInfo('Added an unused Squad test Op Pass.');
  };

  const removeTestPasses = async () => {
    const result = await request(() => api.DELETE('/api/v1/subscriptions/test/pass/'));
    if ('failure' in result) return toast(failureMessage(result.failure), 'error');
    await refreshMe();
    notifyInfo('Removed the test Op Passes.');
  };

  const fresh = async () => {
    const { failed } = await freshInstall();
    if (failed.length > 0) console.error(`[dev] fresh install skipped ${failed.join(', ')}`);
    DevSettings.reload();
  };

  return (
      <DevMenu
        actions={[
          { label: 'Seed 5k', icon: 'database-plus-outline', onPress: () => void seed() },
          {
            // Shows the first-launch callsign sheet again.
            label: 'Reset callsign',
            icon: 'account-edit-outline',
            onPress: () => {
              useProfile.getState().resetProfile();
              router.push('/callsign');
            },
          },
          // Shows the first-launch landing screen again (the missions route sends it there).
          { label: 'Landing', icon: 'rocket-launch-outline', onPress: () => useProfile.getState().resetLanding() },
          {
            label: `Test subscription: ${testPlan ? PLAN_NAMES[testPlan] : 'Off'}`,
            icon: testPlan ? 'star' : 'star-outline',
            onPress: () => void once(nextTestSubscription),
          },
          { label: 'Test subscription: end in 1 min', icon: 'timer-sand', onPress: () => void once(lapseSoon) },
          { label: 'Add test Op Pass', icon: 'ticket-outline', onPress: () => void once(addTestPass) },
          ...(testPasses > 0
            ? [{ label: `Remove test Op Passes (${testPasses})`, icon: 'ticket-confirmation-outline' as const, onPress: () => void once(removeTestPasses) }]
            : []),
          { label: 'Copy fixtures', icon: 'content-copy', onPress: () => void copyFixtures() },
          {
            label: 'Reset to fixtures',
            icon: 'database-refresh-outline',
            onPress: () => void once(reset),
            confirm: { title: 'Reset to fixtures?', message: "Replaces this account's missions with the fixtures.", confirmLabel: 'Reset' },
          },
          {
            label: 'Empty',
            icon: 'delete-sweep-outline',
            onPress: () => void once(empty),
            confirm: { title: 'Empty?', message: "Deletes this account's missions.", confirmLabel: 'Empty' },
          },
          {
            label: 'Fresh install',
            icon: 'cellphone-arrow-down',
            onPress: () => void once(fresh),
            confirm: { title: 'Fresh install?', message: "Clears every account's missions and all app settings on this device.", confirmLabel: 'Erase' },
          },
          // Activity in each of its states, on sample data (nothing read or written).
          { label: 'Activity preview', icon: 'history', onPress: () => router.push('/dev/activity') },
          // One example of each kind of toast, held for EXAMPLE_TOAST_MS so its look can be checked.
          {
            label: 'Info toast',
            icon: 'information-outline',
            onPress: () => useToast.getState().show('Callsign set to VIPER 1 from your account', 'info', { emphasis: 'VIPER 1', durationMs: EXAMPLE_TOAST_MS }),
          },
          {
            label: 'Error toast',
            icon: 'alert-circle-outline',
            onPress: () =>
              useToast.getState().show('There is already an overlay named Fires.', 'error', { detail: 'Choose a different name.', durationMs: EXAMPLE_TOAST_MS }),
          },
          {
            label: 'Average toast',
            icon: 'vibrate',
            onPress: () => useToast.getState().show(AVERAGE_START_MESSAGE, 'average', { title: AVERAGE_START_TITLE, durationMs: EXAMPLE_TOAST_MS }),
          },
        ]}
      />
  );
}
