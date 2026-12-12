import * as Clipboard from 'expo-clipboard';
import { useRouter } from 'expo-router';
import { useRef } from 'react';
import { DevSettings } from 'react-native';

import { refreshMe } from '@/features/account/refresh-me';
import { type Plan, PLAN_NAMES } from '@/features/account/subscription';
import { request } from '@/features/account/request';
import { notifyInfo } from '@/features/feedback/feedback';
import { devSweep, sharingMessage } from '@/features/sharing/api';
import { AVERAGE_START_MESSAGE, AVERAGE_START_TITLE } from '@/features/location/average-actions';
import { api } from '@/lib/api/client';
import { failureMessage } from '@/lib/api/errors';
import { useCommandContext } from '@/lib/db/command-context-provider';
import { useAccount } from '@/stores/account';
import { useLocationSharing } from '@/stores/location-sharing';
import { useProfile } from '@/stores/profile';
import { useToast } from '@/stores/toast';

import { emptyMissions, PERF_SEED_COUNT, resetToFixtures, seedPerformanceMission } from './commands';
import { DevMenu } from './DevMenu';
import { fixtureSummary, formatFixture, parseFixture, toFixture } from './fixtures';
import fixtureFile from './fixtures/missions.json';
import { freshInstall } from './fresh-install';
import { readFixtureTables } from './repository';

const NOT_WHILE_SYNCED = 'Not available while this account syncs.';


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
  /** Turns the test subscription on at `next` (a tier), or off (null): straight to it, from whatever is on. */
  const setTestSubscription = async (next: Plan | null) => {
    if (next === null) {
      const result = await request(() => api.DELETE('/api/v1/subscriptions/test/'));
      if ('failure' in result) return toast(failureMessage(result.failure), 'error');
      await refreshMe();
      return notifyInfo('Test subscription off. Syncing stops.');
    }
    const result = await request(() => api.POST('/api/v1/subscriptions/test/', { body: { plan: next } }));
    if ('failure' in result) return toast(failureMessage(result.failure), 'error');
    await refreshMe();
    notifyInfo(`Test subscription on: ${PLAN_NAMES[result.data.plan]}, ${result.data.seats} members.`);
  };

  /** A test subscription on the same tier (Squad when none) that ends in a minute: to watch a lapse happen. */
  const lapseSoon = async () => {
    const plan = testPlan ?? 'squad';
    const result = await request(() => api.POST('/api/v1/subscriptions/test/', { body: { plan, minutes: 1 } }));
    if ('failure' in result) return toast(failureMessage(result.failure), 'error');
    await refreshMe();
    notifyInfo(`Test subscription on: ${PLAN_NAMES[plan]}, ending in 1 minute.`);
  };

  const addTestPass = async (plan: Plan) => {
    const result = await request(() => api.POST('/api/v1/subscriptions/test/pass/', { body: { plan } }));
    if ('failure' in result) return toast(failureMessage(result.failure), 'error');
    await refreshMe();
    notifyInfo(`Added an unused ${PLAN_NAMES[plan]} test Op Pass.`);
  };

  const removeTestPasses = async () => {
    const result = await request(() => api.DELETE('/api/v1/subscriptions/test/pass/'));
    if ('failure' in result) return toast(failureMessage(result.failure), 'error');
    await refreshMe();
    notifyInfo('Removed the test Op Passes.');
  };

  /** Runs the server's daily sweep now on this account's missions: those nothing pays for come off the server. */
  const sweep = async () => {
    const result = await devSweep();
    if (!result.ok) return toast(sharingMessage(result.error), 'error');
    notifyInfo('Removed unpaid missions from the server. Each device keeps its own copy once it syncs.');
  };

  const testPlanLabel = (plan: Plan | null) => `Test subscription: ${plan ? PLAN_NAMES[plan] : 'Off'}${plan === testPlan ? ' (on)' : ''}`;
  const testPlanIcon = (plan: Plan | null) => (plan === testPlan ? ('star' as const) : ('star-outline' as const));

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
            // The background sharing sheet is asked once per install: this lets it show again. It opens over a running
            // shared mission's map with the switch on and only While Using allowed (set that in Settings first).
            label: 'Show background sharing sheet again',
            icon: 'map-marker-radius-outline',
            onPress: () => {
              useLocationSharing.setState({ askedForAlways: false });
              toast("It shows on a running shared mission's map when location is set to While Using.");
            },
          },
          // One row per tier (and Off), straight to it; the one on has a filled star and "(on)". Written out: a row
          // built in a loop trips the hooks lint over `once`'s ref.
          { label: testPlanLabel(null), icon: testPlanIcon(null), onPress: () => void once(() => setTestSubscription(null)) },
          { label: testPlanLabel('squad'), icon: testPlanIcon('squad'), onPress: () => void once(() => setTestSubscription('squad')) },
          { label: testPlanLabel('platoon'), icon: testPlanIcon('platoon'), onPress: () => void once(() => setTestSubscription('platoon')) },
          { label: testPlanLabel('company'), icon: testPlanIcon('company'), onPress: () => void once(() => setTestSubscription('company')) },
          { label: testPlanLabel('battalion'), icon: testPlanIcon('battalion'), onPress: () => void once(() => setTestSubscription('battalion')) },
          { label: 'Test subscription: end in 1 min', icon: 'timer-sand', onPress: () => void once(lapseSoon) },
          { label: 'Add test Op Pass: Squad', icon: 'ticket-outline', onPress: () => void once(() => addTestPass('squad')) },
          { label: 'Add test Op Pass: Platoon', icon: 'ticket-outline', onPress: () => void once(() => addTestPass('platoon')) },
          { label: 'Add test Op Pass: Company', icon: 'ticket-outline', onPress: () => void once(() => addTestPass('company')) },
          ...(testPasses > 0
            ? [{ label: `Remove test Op Passes (${testPasses})`, icon: 'ticket-confirmation-outline' as const, onPress: () => void once(removeTestPasses) }]
            : []),
          { label: 'Remove unpaid missions now', icon: 'cloud-remove-outline', onPress: () => void once(sweep) },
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
          // The Team menu in each of its states, on sample members (nothing read or written).
          { label: 'Team preview', icon: 'account-group-outline', onPress: () => router.push('/dev/team') },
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
