import { useRouter } from 'expo-router';
import { useState } from 'react';
import { Pressable, Text, View } from 'react-native';

import { FormSheet } from '@/components/ui/FormSheet';
import { SheetButtons } from '@/components/ui/SheetButtons';
import { refreshMe } from '@/features/account/refresh-me';
import { useCommandContext } from '@/lib/db/command-context-provider';
import { useAccount } from '@/stores/account';
import { useToast } from '@/stores/toast';

import { addOpPassOnServer, type MissionSharing, type SharingResult } from './api';
import { biggerPasses, coverOf, optionName, startPlan, type CoverOption } from './cover';
import { coverDetail, passAdded, sharingMessage, START_WITH, USE_PASS } from './messages';
import { useSharingAnswers } from './sharing-answers';
import { startMission } from './start-mission';

export type CoverMode = 'start' | 'add';

const keyOf = (option: CoverOption) => (option.kind === 'pass' ? option.passId : 'subscription');

/**
 * A form sheet over Team (like New mission) for the host to pick what covers their mission. `start`: Start with…, when
 * they have more than one thing that fits its players (their subscription and an Op Pass, or several passes); the
 * subscription is picked to begin with, so a pass is only spent on purpose. `add`: Use an Op Pass on the running
 * mission, from their unused passes bigger than its seats now (smallest first). The answer goes to Team's card; a
 * refusal shows here, saying what to do.
 */
export function CoverSheet({ missionId, mode, players, seats }: { missionId: string; mode: CoverMode; players: number; seats: number }) {
  const ctx = useCommandContext();
  const router = useRouter();
  const user = useAccount((s) => s.user);
  const [now] = useState(Date.now);
  const cover = coverOf(user, missionId, now);
  const plan = startPlan(cover, players);
  const options: CoverOption[] = mode === 'add' ? biggerPasses(cover, seats) : plan.kind === 'choose' ? plan.options : [];
  const [picked, setPicked] = useState<string | null>(null);
  const chosen = options.find((o) => keyOf(o) === picked) ?? options[0] ?? null;
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const copy = mode === 'add' ? USE_PASS : START_WITH;
  const close = () => router.back();

  const submit = async () => {
    if (!chosen || busy) return;
    setBusy(true);
    setError(null);
    const pass = chosen.kind === 'pass' ? chosen.passId : null;
    let r: SharingResult<MissionSharing>;
    try {
      r = mode === 'add' && pass ? await addOpPassOnServer(missionId, pass) : await startMission(ctx, missionId, undefined, pass);
    } catch (e) {
      console.error(`[sharing] ${mode}`, e);
      r = { ok: false, error: { code: 'unknown', message: '' } };
    }
    setBusy(false);
    if (!r.ok) return setError(sharingMessage(r.error, mode === 'add' ? 'addPass' : 'start'));
    useSharingAnswers.getState().publish(missionId, r.value);
    if (mode === 'add') {
      useToast.getState().show(passAdded(optionName(chosen), chosen.seats), 'info');
      // The pass is used now: the account's passes (Account, Plans) catch up. Start does the same itself.
      void refreshMe().catch(() => {});
    }
    router.back();
  };

  return (
    <FormSheet testID="cover-sheet" title={copy.title} onClose={close} closeButton scroll>
      <Text className="text-sm text-text-muted">{copy.hint}</Text>
      <View accessibilityRole="radiogroup" className="gap-3">
        {options.map((option) => {
          const selected = chosen !== null && keyOf(option) === keyOf(chosen);
          const name = optionName(option);
          const detail = coverDetail(option);
          return (
            <Pressable
              key={keyOf(option)}
              accessibilityRole="radio"
              accessibilityLabel={`${name}, ${detail}`}
              accessibilityState={{ checked: selected }}
              onPress={() => setPicked(keyOf(option))}
              className={`active:opacity-60 min-h-16 flex-row items-center gap-4 rounded-2xl border px-4 py-3 ${selected ? 'border-accent bg-accent-selected' : 'border-border bg-surface'}`}>
              <View className={`h-6 w-6 items-center justify-center rounded-full border-2 ${selected ? 'border-accent bg-accent' : 'border-text-muted'}`}>
                {selected ? <View className="h-2.5 w-2.5 rounded-full bg-on-accent" /> : null}
              </View>
              <View className="flex-1 gap-1">
                <Text className="font-mono-bold text-sm tracking-[2px] text-text">{name.toUpperCase()}</Text>
                <Text className="font-mono text-sm text-text-muted">{detail}</Text>
              </View>
            </Pressable>
          );
        })}
      </View>
      {error ? <Text className="text-sm text-danger">{error}</Text> : null}
      <SheetButtons submitLabel={copy.submit} busy={busy || chosen === null} onSubmit={() => void submit()} onCancel={close} />
    </FormSheet>
  );
}
