import { useState } from 'react';
import { ActivityIndicator, Pressable, Text, View } from 'react-native';

import { ConfirmDialog } from '@/components/ui/ConfirmDialog';
import { TeamDevMenu } from '@/features/dev/TeamDevMenu';
import { Icon } from '@/components/ui/Icon';
import { useCommandContext } from '@/lib/db/command-context-provider';
import { useToast } from '@/stores/toast';
import { useTheme } from '@/theme/ThemeProvider';

import type { MissionSharing, SharingResult } from '../api';
import { END_CONFIRM, ENDING, notRunningLine, PERSONAL_MISSION, runningLine, sharingMessage, STARTING } from '../messages';
import { endMission, startMission } from '../start-mission';
import { useMissionSharing } from '../use-mission-sharing';
import { TeamCard, TeamSection } from './team-parts';

type Props = {
  missionId: string;
  /** The mission's host (its owner, or a personal mission's): Start and End are theirs. */
  host: boolean;
  /** Only on this phone: never shared, so the server has nothing to say about it yet. */
  personal: boolean;
};

/**
 * Team's top card: whether the mission is running, its players and seats, and, for its host, Start or End. A personal
 * mission says it's only on this phone; Start shares it. End asks first (it stops the whole team's map). Failures show as
 * toasts that say what happened and what to do next.
 */
export function SharingSection({ missionId, host, personal }: Props) {
  const ctx = useCommandContext();
  const { colors } = useTheme();
  const sharing = useMissionSharing(missionId, !personal);
  const [busy, setBusy] = useState<'start' | 'end' | null>(null);
  const [confirmEnd, setConfirmEnd] = useState(false);
  const status = sharing.status;

  const run = async (action: 'start' | 'end', send: () => Promise<SharingResult<MissionSharing>>) => {
    if (busy) return;
    setBusy(action);
    try {
      const r = await send();
      if (r.ok) sharing.set(r.value);
      else useToast.getState().show(sharingMessage(r.error, action));
    } catch (error) {
      console.error(`[sharing] ${action}`, error);
      useToast.getState().show(sharingMessage({ code: 'unknown', message: '' }, action));
    } finally {
      setBusy(null);
    }
  };

  const running = !personal && status?.running === true;
  const line = personal
    ? PERSONAL_MISSION
    : !status
      ? null
      : status.running
        ? runningLine(status.players, status.seats)
        : notRunningLine(status.state as Exclude<MissionSharing['state'], 'running'>, host);
  const canAct = host && (personal || status !== null);

  return (
    <TeamSection testID="team-sharing" label="Sharing">
      <TeamCard>
        <View className="gap-3 px-3 py-3">
          <View className="min-h-10 flex-row items-center gap-3">
            <Icon name={running ? 'broadcast' : 'broadcast-off'} size={22} color={running ? colors.accent : colors['text-muted']} />
            {line ? (
              <Text testID="team-sharing-line" className="flex-1 text-base text-text">
                {line}
              </Text>
            ) : (
              <ActivityIndicator testID="team-sharing-loading" color={colors['text-muted']} />
            )}
            {/* Development builds: make it idle, or fill its seats with placeholder players. */}
            {__DEV__ && host && !personal ? <TeamDevMenu missionId={missionId} status={status} /> : null}
          </View>
          {canAct ? (
            running ? (
              <SharingButton label="End mission" text={busy === 'end' ? ENDING : 'End mission'} busy={busy !== null} onPress={() => setConfirmEnd(true)} />
            ) : (
              <SharingButton
                label="Start mission"
                text={busy === 'start' ? STARTING : 'Start mission'}
                accent
                busy={busy !== null}
                onPress={() => void run('start', () => startMission(ctx, missionId))}
              />
            )
          ) : null}
        </View>
      </TeamCard>
      <ConfirmDialog
        visible={confirmEnd}
        title={END_CONFIRM.title}
        message={END_CONFIRM.message}
        confirmLabel={END_CONFIRM.confirm}
        tone="danger"
        onConfirm={() => {
          setConfirmEnd(false);
          void run('end', () => endMission(missionId));
        }}
        onCancel={() => setConfirmEnd(false)}
      />
    </TeamSection>
  );
}

/** Start (amber) or End (bordered): full width, like Team's other buttons. */
function SharingButton({ label, text, accent = false, busy, onPress }: { label: string; text: string; accent?: boolean; busy: boolean; onPress: () => void }) {
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityState={{ disabled: busy, busy }}
      disabled={busy}
      onPress={onPress}
      className={`h-12 items-center justify-center rounded-xl px-4 active:opacity-60 ${accent ? 'bg-accent' : 'border border-border bg-surface-raised'} ${busy ? 'opacity-50' : ''}`}>
      <Text className={`text-lg font-bold ${accent ? 'text-on-accent' : 'text-text'}`}>{text}</Text>
    </Pressable>
  );
}
