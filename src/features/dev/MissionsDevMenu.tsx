import * as Clipboard from 'expo-clipboard';
import { useRouter } from 'expo-router';
import { useRef, useState } from 'react';
import { DevSettings } from 'react-native';

import { ConfirmDialog } from '@/components/ui/ConfirmDialog';
import { useCommandContext } from '@/lib/db/command-context-provider';
import { useProfile } from '@/stores/profile';
import { useToast } from '@/stores/toast';

import { emptyMissions, PERF_SEED_COUNT, resetToFixtures, seedPerformanceMission } from './commands';
import { DevMenu } from './DevMenu';
import { fixtureSummary, formatFixture, parseFixture, toFixture } from './fixtures';
import fixtureFile from './fixtures/missions.json';
import { freshInstall } from './fresh-install';
import { readFixtureTables } from './repository';

type Confirm = { title: string; message: string; confirmLabel: string; run: () => Promise<void> };

/**
 * Development builds only (MissionsScreen renders it under `__DEV__`): the missions screen's developer actions. The
 * ones that delete data ask first.
 */
export function MissionsDevMenu({ onOpenMission }: { onOpenMission: (missionId: string) => void }) {
  const ctx = useCommandContext();
  const router = useRouter();
  const [confirm, setConfirm] = useState<Confirm | null>(null);
  const busy = useRef(false);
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

  const reset = async () => {
    const fixture = parseFixture(fixtureFile);
    if (!fixture) return toast('fixtures/missions.json is not a fixture file', 'error');
    const result = await resetToFixtures(ctx, fixture);
    toast(result.ok ? `Reset to fixtures: ${fixtureSummary(fixture)}` : `Reset failed: ${result.message}`, result.ok ? 'info' : 'error');
  };

  const empty = async () => {
    const result = await emptyMissions(ctx);
    toast(result.ok ? "Emptied this account's missions" : `Empty failed: ${result.message}`, result.ok ? 'info' : 'error');
  };

  const fresh = async () => {
    const { failed } = await freshInstall();
    if (failed.length > 0) console.error(`[dev] fresh install skipped ${failed.join(', ')}`);
    DevSettings.reload();
  };

  return (
    <>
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
          { label: 'Copy fixtures', icon: 'content-copy', onPress: () => void copyFixtures() },
          {
            label: 'Reset to fixtures',
            icon: 'database-refresh-outline',
            onPress: () =>
              setConfirm({ title: 'Reset to fixtures?', message: "Replaces this account's missions with the fixtures.", confirmLabel: 'Reset', run: reset }),
          },
          {
            label: 'Empty',
            icon: 'delete-sweep-outline',
            onPress: () => setConfirm({ title: 'Empty?', message: "Deletes this account's missions.", confirmLabel: 'Empty', run: empty }),
          },
          {
            label: 'Fresh install',
            icon: 'cellphone-arrow-down',
            onPress: () =>
              setConfirm({
                title: 'Fresh install?',
                message: "Clears every account's missions and all app settings on this phone.",
                confirmLabel: 'Erase',
                run: fresh,
              }),
          },
        ]}
      />
      <ConfirmDialog
        visible={confirm !== null}
        title={confirm?.title ?? ''}
        message={confirm?.message ?? ''}
        confirmLabel={confirm?.confirmLabel ?? ''}
        onConfirm={() => {
          if (!confirm) return;
          setConfirm(null);
          void once(confirm.run);
        }}
        onCancel={() => setConfirm(null)}
      />
    </>
  );
}
