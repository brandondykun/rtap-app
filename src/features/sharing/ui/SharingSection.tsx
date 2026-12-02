import { useIsFocused, useRouter } from 'expo-router';
import { useEffect, useRef, useState } from 'react';
import { ActivityIndicator, Pressable, Text, View } from 'react-native';

import { ConfirmDialog } from '@/components/ui/ConfirmDialog';
import { TeamDevMenu } from '@/features/dev/TeamDevMenu';
import { Icon } from '@/components/ui/Icon';
import { RunTag } from '@/features/missions/list/RunTag';
import { formatDateTime, PLAN_NAMES } from '@/features/account/subscription';
import { useCommandContext } from '@/lib/db/command-context-provider';
import { useAccount } from '@/stores/account';
import { useToast } from '@/stores/toast';
import { useTheme } from '@/theme/ThemeProvider';

import type { MissionSharing, SharingResult } from '../api';
import { biggerPasses, coverOf, startPlan } from '../cover';
import {
  END_CONFIRM,
  ENDING,
  fullMissionHint,
  MISSION_AT_CAPACITY,
  notRunningLine,
  overSeatsLine,
  passLine,
  PERSONAL_MISSION,
  membersCount,
  membersWord,
  runningLine,
  sharingMessage,
  STARTING,
} from '../messages';
import { useMissionIntent } from '../mission-intent';
import { useSharingAnswers } from '../sharing-answers';
import { canStart, endMission, startMission } from '../start-mission';
import { useMissionRunState, type RunState } from '../mission-run';
import { useMissionSharing } from '../use-mission-sharing';
import { ShareButton } from './ShareButton';
import { TeamCard, TeamSection } from './team-parts';

type Props = {
  missionId: string;
  /** The mission's host (its owner, or a personal mission's): Start and End are theirs. */
  host: boolean;
  /** Only on this phone: never shared, so the server has nothing to say about it yet. */
  personal: boolean;
  /** Its active members, the host included, as synced (unknown before its team has synced). */
  players?: number;
};

/**
 * Team's top card: whether the mission is running, its players and seats, and, for its host, Start or End. A personal
 * mission says it's only on this phone; Start shares it. End asks first (it stops the whole team's map). Failures show as
 * toasts that say what happened and what to do next.
 *
 * Seats, for the host: when they have more than one thing that fits the players (their subscription and an Op Pass, or
 * several passes), Start opens Start with… to pick. A full running mission says how to make room, with Use an Op Pass
 * (when they have a bigger one) and See plans. A stopped mission with more players than anything they have allows says
 * how many to remove (from the members below), with See plans, and no Start until they fit.
 */
export function SharingSection({ missionId, host, personal, players }: Props) {
  const ctx = useCommandContext();
  const router = useRouter();
  const user = useAccount((s) => s.user);
  // When the card opened: whether the account's subscription or pass still covers it is read against it.
  const [now] = useState(Date.now);
  const { colors } = useTheme();
  // Whether it runs comes through sync. The host's card also asks the server once for why not, the plan's seats and
  // the Op Pass on it; a member's only while it runs, for the pass. Again whenever whether it runs or its players change.
  const synced = useMissionRunState(missionId);
  const sharing = useMissionSharing(missionId, !personal && (host || synced === 'running'), `${synced}:${players ?? ''}`);
  const [busy, setBusy] = useState<'start' | 'end' | null>(null);
  const [confirmEnd, setConfirmEnd] = useState(false);
  // Start's or End's answer, shown until sync brings the change (a second or two), so the button doesn't flick back.
  const [answered, setAnswered] = useState<{ running: boolean; over: RunState | null } | null>(null);
  // Seats and the reason it stopped are the host's to act on; members' cards show the synced state, as before.
  const status = host ? sharing.status : null;
  const passStatus = sharing.status;

  // Start with… or Use an Op Pass answered on its sheet (this card stays mounted under it): shown here at once, as for
  // this card's own Start.
  const syncedNow = useRef(synced);
  useEffect(() => {
    syncedNow.current = synced;
  }, [synced]);
  const setStatus = sharing.set;
  useEffect(
    () =>
      useSharingAnswers.subscribe((state, prev) => {
        const answer = state.answer;
        if (!answer || answer === prev.answer || answer.missionId !== missionId) return;
        setStatus(answer.status);
        setAnswered({ running: answer.status.running, over: syncedNow.current });
      }),
    [missionId, setStatus],
  );

  const run = async (action: 'start' | 'end', send: () => Promise<SharingResult<MissionSharing>>) => {
    if (busy) return;
    setBusy(action);
    try {
      const before = synced;
      const r = await send();
      if (r.ok) {
        sharing.set(r.value);
        setAnswered({ running: r.value.running, over: before });
      } else useToast.getState().show(sharingMessage(r.error, action));
    } catch (error) {
      console.error(`[sharing] ${action}`, error);
      useToast.getState().show(sharingMessage({ code: 'unknown', message: '' }, action));
    } finally {
      setBusy(null);
    }
  };

  // Not read yet (a moment on first open): a spinner and no button, never Start turning into End.
  const loading = !personal && synced === null;
  const running = !personal && !loading && (answered && answered.over === synced ? answered.running : synced === 'running');
  const why = (): string => {
    // The server's reason when it agrees the mission is stopped; else what sync says.
    if (status && !status.running) return notRunningLine(status.state as Exclude<MissionSharing['state'], 'running'>, host);
    return notRunningLine(synced === 'running' || synced === null ? 'stopped' : synced, host);
  };
  const playerCount = players ?? status?.players ?? 1;
  const seats = status?.seats ?? null;
  // Every seat taken (or more players than seats, after a downgrade): no one else can join, so the count shows red.
  const full = running && seats !== null && playerCount >= seats;
  const line = personal ? PERSONAL_MISSION : loading ? null : running ? runningLine(playerCount, seats) : why();
  // The Op Pass on a running mission, and whether its end stops sharing.
  const pass =
    running && passStatus?.running && passStatus.op_pass_expires_at && passStatus.op_pass_plan
      ? passLine(`${PLAN_NAMES[passStatus.op_pass_plan]} Op Pass`, formatDateTime(Date.parse(passStatus.op_pass_expires_at)), passStatus.op_pass_ends_sharing, host)
      : null;
  const canAct = host && !loading;
  // A host with no subscription or Op Pass for it: Start sharing opens Plans, which comes back here and starts it once
  // bought, rather than a Start that can only be refused.
  const needsPlan = canAct && !running && user !== null && !canStart(user, missionId, now);
  // What Start does with what the host has (as /me last said) for this many players.
  const cover = coverOf(user, missionId, now);
  const plan = canAct && !running && !needsPlan && !personal ? startPlan(cover, playerCount) : null;
  const over = plan?.kind === 'over' ? plan : null;
  const bigger = full ? biggerPasses(cover, seats ?? 0) : [];
  const openCover = (mode: 'start' | 'add') =>
    router.push({ pathname: '/team/cover/[missionId]', params: { missionId, mode, players: String(playerCount), seats: String(seats ?? 0) } });
  const start = () => {
    if (needsPlan) router.push({ pathname: '/plans', params: { start: missionId } });
    else if (plan?.kind === 'choose') openCover('start');
    else void run('start', () => startMission(ctx, missionId));
  };

  // Back from Plans having bought something to start sharing this mission: start it now, with what was bought.
  const focused = useIsFocused();
  const intent = useMissionIntent((st) => st.intent);
  const latestStart = useRef(start);
  useEffect(() => {
    latestStart.current = start;
  });
  useEffect(() => {
    if (!focused || !canAct || intent?.action !== 'start' || intent.missionId !== missionId) return;
    if (useMissionIntent.getState().take(intent.id)) latestStart.current();
  }, [focused, canAct, intent, missionId]);

  return (
    <TeamSection testID="team-sharing" label="Sharing">
      <TeamCard>
        <View className="gap-3 px-3 py-3">
          <View className="min-h-10 flex-row items-center gap-3">
            {loading ? null : <Icon name={running ? 'broadcast' : 'broadcast-off'} size={22} color={running ? colors.accent : colors['text-muted']} />}
            {line ? (
              running ? (
                // The LIVE tag as on the mission card, then its members against its seats ("2/9 members").
                <View
                  testID="team-sharing-line"
                  accessible
                  accessibilityLabel={full ? `${line}, ${MISSION_AT_CAPACITY}` : line}
                  className="flex-1 flex-row flex-wrap items-center gap-x-2 gap-y-1">
                  <RunTag state="running" />
                  <Text testID="team-sharing-players" className="text-base text-text-body">
                    <Text className={`font-mono-bold ${full ? 'text-danger' : 'text-text'}`}>{membersCount(playerCount, seats)}</Text>
                    {` ${membersWord(playerCount, seats)}`}
                  </Text>
                </View>
              ) : (
                <Text testID="team-sharing-line" className="flex-1 text-base text-text">
                  {over ? overSeatsLine(over.players, over.seats) : line}
                </Text>
              )
            ) : (
              <ActivityIndicator testID="team-sharing-loading" color={colors['text-muted']} />
            )}
            {/* Development builds: make it idle, or fill its seats with placeholder players. */}
            {__DEV__ && host && !personal ? <TeamDevMenu missionId={missionId} status={status} /> : null}
          </View>
          {pass ? (
            <View testID="team-sharing-pass" className="flex-row items-start gap-3">
              <Icon name="ticket-outline" size={22} color={colors['text-muted']} />
              <Text className="flex-1 text-sm text-text-muted">{pass}</Text>
            </View>
          ) : null}
          {canAct ? (
            running ? (
              <ShareButton kind="stop" text={busy === 'end' ? ENDING : undefined} busy={busy !== null} onPress={() => setConfirmEnd(true)} />
            ) : over ? null : (
              <ShareButton kind="start" text={busy === 'start' ? STARTING : undefined} busy={busy !== null} onPress={start} />
            )
          ) : null}
          {canAct && full ? (
            <Text testID="team-sharing-full" className="text-sm text-text-muted">
              {fullMissionHint(bigger.length > 0)}
            </Text>
          ) : null}
          {canAct && full && bigger.length > 0 ? (
            <SharingButton label="Use an Op Pass" text="Use an Op Pass" busy={busy !== null} onPress={() => openCover('add')} />
          ) : null}
          {over || (canAct && full) ? (
            <SharingButton label="See plans" text="See plans" busy={busy !== null} onPress={() => router.push('/plans')} />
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
/** Team's other buttons under the sharing card (Use an Op Pass, See plans); Start and Stop are the ShareButton. */
function SharingButton({ label, text, busy, onPress }: { label: string; text: string; busy: boolean; onPress: () => void }) {
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityState={{ disabled: busy, busy }}
      disabled={busy}
      onPress={onPress}
      className={`h-12 items-center justify-center rounded-xl border border-border bg-surface-raised px-4 active:opacity-60 ${busy ? 'opacity-50' : ''}`}>
      <Text className="text-lg font-bold text-text">{text}</Text>
    </Pressable>
  );
}
