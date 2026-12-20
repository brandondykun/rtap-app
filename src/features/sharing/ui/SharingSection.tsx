import { useIsFocused, useRouter } from 'expo-router';
import { useEffect, useRef, useState, type ReactNode } from 'react';
import { ActivityIndicator, Pressable, Text, View } from 'react-native';

import { TeamDevMenu } from '@/features/dev/TeamDevMenu';
import { Icon } from '@/components/ui/Icon';
import { useAgeNow } from '@/features/live/age';
import { formatAgo } from '@/features/missions/format';
import { PlaceTag, RunTag } from '@/features/missions/list/RunTag';
import { refreshMe } from '@/features/account/refresh-me';
import { formatDateTime, PLAN_NAMES } from '@/features/account/subscription';
import { useCommandContext } from '@/lib/db/command-context-provider';
import { useAccount } from '@/stores/account';
import { useToast } from '@/stores/toast';
import { useTheme } from '@/theme/ThemeProvider';

import type { MissionSharing, SharingResult } from '../api';
import { biggerPasses, coverOf, startPlan } from '../cover';
import {
  ENDING,
  fullMissionHint,
  HOSTED_BY,
  PLACE_TAG,
  RUN_TAG,
  runWhen,
  SEE_PLANS,
  SHARE_CAPTION,
  MISSION_AT_CAPACITY,
  notRunningLine,
  overSeatsLine,
  passLine,
  PERSONAL_MISSION,
  membersCount,
  membersWord,
  sharingMessage,
  STARTING,
} from '../messages';
import { useMissionIntent } from '../mission-intent';
import { useSharingAnswers } from '../sharing-answers';
import { canStart, startMission } from '../start-mission';
import { useMissionRun, useMissionRunState, type RunState } from '../mission-run';
import { useMissionSharing } from '../use-mission-sharing';
import { ShareButton } from './ShareButton';
import { StatusCard, TeamTag } from './team-parts';

type Props = {
  missionId: string;
  /** The mission's host (its owner, or a personal mission's): Start and End are theirs. */
  host: boolean;
  /** Only on this phone: never shared, so the server has nothing to say about it yet. */
  personal: boolean;
  /** Its active members, the host included, as synced (unknown before its team has synced). */
  players?: number;
  /** The mission's name, for the sheet saying a subscription or Op Pass is needed. */
  name?: string;
  /** The mission's name as Team shows it, above the status line. */
  title?: ReactNode;
  /** A member's view: the owner's callsign, under the status line ("Hosted by RAVEN"). */
  hostedBy?: string | null;
};

/**
 * Team's top card: whether the mission is running, its players and seats, and, for its host, Start or End. A personal
 * mission says it's only on this phone; Start shares it. End asks first, in a sheet (it stops the whole team's map). Failures show as
 * toasts that say what happened and what to do next.
 *
 * Seats, for the host: when they have more than one thing that fits the players (their subscription and an Op Pass, or
 * several passes), Start opens Start with… to pick. A full running mission says how to make room, with Use an Op Pass
 * (when they have a bigger one) and See plans. A stopped mission with more players than anything they have allows says
 * how many to remove (from the members below), with See plans, and no Start until they fit.
 */
export function SharingSection({ missionId, host, personal, players, name, title = null, hostedBy = null }: Props) {
  const ctx = useCommandContext();
  const router = useRouter();
  const user = useAccount((s) => s.user);
  // When the card opened: whether the account's subscription or pass still covers it is read against it.
  const [now, setNow] = useState(Date.now);
  const { colors } = useTheme();
  // Whether it runs comes through sync. The host's card also asks the server once for why not, the plan's seats and
  // the Op Pass on it; a member's only while it runs, for the pass. Again whenever whether it runs or its players change.
  const synced = useMissionRunState(missionId);
  const sharing = useMissionSharing(missionId, !personal && (host || synced === 'running'), `${synced}:${players ?? ''}`);
  const [busy, setBusy] = useState<'start' | 'end' | null>(null);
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
  // A host's mission stopped by itself: why (unused, or the plan ran out) decides the card, so wait for the server's
  // answer rather than show the plain card that turns red a moment later. Offline, the line that covers both.
  const reasonPending = host && !personal && synced === 'stopped' && !answered && !(sharing.status && !sharing.status.running) && !sharing.settled;
  const loading = !personal && (synced === null || reasonPending);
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
  const line = personal ? PERSONAL_MISSION : loading || running ? null : why();
  // The Op Pass on a running mission, and whether its end stops sharing.
  const pass =
    running && passStatus?.running && passStatus.op_pass_expires_at && passStatus.op_pass_plan
      ? passLine(`${PLAN_NAMES[passStatus.op_pass_plan]} Op Pass`, formatDateTime(Date.parse(passStatus.op_pass_expires_at)), passStatus.op_pass_ends_sharing, host)
      : null;
  const canAct = host && !loading;
  // A host with no subscription or Op Pass for it: Start sharing opens a sheet saying so, with See plans (Plans comes
  // back here and starts it once bought), rather than a Start that can only be refused.
  const needsPlan = canAct && !running && user !== null && !canStart(user, missionId, now);
  // What Start does with what the host has (as /me last said) for this many players. A personal mission too: its
  // first Start with only an Op Pass opens Start with…, never a start the server refuses for want of a pick.
  const cover = coverOf(user, missionId, now);
  const plan = canAct && !running && !needsPlan ? startPlan(cover, playerCount) : null;
  const over = plan?.kind === 'over' ? plan : null;
  const bigger = full ? biggerPasses(cover, seats ?? 0) : [];
  const openCover = (mode: 'start' | 'add') =>
    router.push({ pathname: '/team/cover/[missionId]', params: { missionId, mode, players: String(playerCount), seats: String(seats ?? 0) } });
  const start = () => {
    if (needsPlan) router.push({ pathname: '/team/plan-needed/[missionId]', params: { missionId, name: name ?? '' } });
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

  // The tag: what the server says when it agrees it stopped (its reason sorts idle and lapsed under STOPPED), else sync.
  const tagState: RunState | null = personal || loading ? null : running ? 'running' : status && !status.running ? tagOf(status.state) : synced === 'running' ? 'stopped' : synced;
  const shownSeats = over ? over.seats : seats;
  const shownCount = over ? over.players : playerCount;
  const red = full || over !== null;
  const countLabel = `${membersCount(shownCount, shownSeats)} ${membersWord(shownCount, shownSeats)}`;
  // When it ended or stopped, after the line: "By you · 20 min ago", "By itself · 3 h ago" (the host's, as synced).
  const runInfo = useMissionRun(missionId);
  // Moves on by itself, so "3 h ago" keeps up while Team stays open.
  const ageNow = useAgeNow();
  const at = runInfo === null || (answered && answered.over === synced) ? null : synced === 'ended' ? runInfo.run.endedAt : synced === 'stopped' ? runInfo.run.runsUntil : null;
  const when =
    host && at !== null && (synced === 'ended' || synced === 'stopped')
      ? runWhen(synced, formatAgo(null, at, ageNow), { host: true, passRanOut: synced === 'stopped' && runInfo?.run.passUntil != null && runInfo.run.passUntil === runInfo.run.runsUntil })
      : null;
  const lapsed = host && !running && status?.state === 'lapsed';
  // Stopped on this device's clock (its run's stop time passed) a moment before the server agrees: it answered
  // "running", so ask again shortly, a few times, for its reason (a lapse, idle) rather than guess.
  const behind = host && !personal && synced === 'stopped' && status?.running === true;
  const tries = useRef(0);
  const askAgain = sharing.again;
  // A new stop (or another mission) gets its own tries.
  useEffect(() => {
    if (!behind) tries.current = 0;
  }, [behind, missionId]);
  useEffect(() => {
    if (!behind || tries.current >= 5) return;
    const timer = setTimeout(() => {
      tries.current += 1;
      askAgain();
    }, 1500);
    return () => clearTimeout(timer);
  }, [behind, status, askAgain]);
  // The server says the plan or pass that covered it ended, which this device may not have heard yet: /me is asked
  // again (once a lapse), so Start, See plans and the seats follow what the host has now, not what they had.
  // Read against the time it answered: a plan or pass that ended after Team opened must not count as running.
  useEffect(() => {
    if (lapsed) void refreshMe().catch(() => {}).finally(() => setNow(Date.now()));
  }, [lapsed]);
  const startButton = <ShareButton kind="start" text={busy === 'start' ? STARTING : undefined} busy={busy !== null} onPress={start} />;
  const seePlans = <SharingButton label={SEE_PLANS} text={SEE_PLANS} busy={busy !== null} onPress={() => router.push('/plans')} />;

  let panel: ReactNode = null;
  if (loading) {
    panel = (
      <StatusCard>
        <ActivityIndicator testID="team-sharing-loading" color={colors['text-muted']} />
      </StatusCard>
    );
  } else if (running) {
    panel = (
      <>
        {canAct && full ? (
          <StatusCard tone="accent" icon="account-multiple-plus-outline" text={fullMissionHint(bigger.length > 0)} testID="team-sharing-full">
            {bigger.length > 0 ? <SharingButton label="Use an Op Pass" text="Use an Op Pass" primary busy={busy !== null} onPress={() => openCover('add')} /> : null}
            {seePlans}
          </StatusCard>
        ) : null}
        {canAct ? (
          <View className="gap-2">
            <ShareButton kind="stop" text={busy === 'end' ? ENDING : undefined} busy={busy !== null} onPress={() => router.push({ pathname: '/team/confirm/[missionId]', params: { missionId, kind: 'end', name: name ?? '' } })} />
            <View className="flex-row items-center gap-2">
              <View className="h-1.5 w-1.5 rounded-full bg-success" />
              <Text testID="team-sharing-caption" className="flex-1 text-sm text-text-muted">
                <Text className="font-bold text-success">{SHARE_CAPTION.live}</Text>
                {SHARE_CAPTION.liveMore}
              </Text>
            </View>
          </View>
        ) : null}
        {pass ? <StatusCard icon="ticket-outline" text={pass} testID="team-sharing-pass" /> : null}
      </>
    );
  } else if (over) {
    panel = (
      <StatusCard tone="danger" icon="alert-circle" text={overSeatsLine(over.players, over.seats)} testID="team-sharing-line">
        {seePlans}
      </StatusCard>
    );
  } else if (lapsed) {
    // Nothing covers it any more: renewing (See plans) comes first, so Start only shows once something would cover it
    // (renewed, or an unused Op Pass), beside See plans at its height.
    panel = (
      <StatusCard tone="danger" icon="alert-circle" text={line ?? ''} testID="team-sharing-line">
        {needsPlan ? (
          seePlans
        ) : (
          <View className="flex-row gap-3">
            <View className="flex-1">{seePlans}</View>
            <View className="flex-[1.3]">
              <ShareButton kind="start" compact text={busy === 'start' ? STARTING : undefined} busy={busy !== null} onPress={start} />
            </View>
          </View>
        )}
      </StatusCard>
    );
  } else {
    panel = (
      <StatusCard>
        <Text testID="team-sharing-line" className="text-sm text-text-body">
          {line}
        </Text>
        {canAct ? startButton : null}
        {when ? (
          <View className="flex-row items-center gap-2">
            {synced === 'ended' ? <View className="h-1.5 w-1.5 rounded-[1px] bg-text-muted" /> : <Icon name="pause" size={12} color={colors['text-muted']} />}
            <Text testID="team-sharing-when" className="flex-1 text-sm text-text-muted">
              {when}
            </Text>
          </View>
        ) : null}
      </StatusCard>
    );
  }

  return (
    <>
      <View testID="team-sharing" className="gap-2">
        {title}
        {loading ? null : (
          <View
            testID="team-sharing-status"
            accessible
            accessibilityLabel={personal ? PLACE_TAG.device : `${RUN_TAG[tagState ?? 'not_started']} · ${countLabel}${full ? `, ${MISSION_AT_CAPACITY}` : ''}`}
            className="flex-row flex-wrap items-center gap-x-2 gap-y-1">
            {personal ? <PlaceTag place="device" inline /> : <RunTag state={tagState ?? 'not_started'} inline />}
            {host && !personal ? <TeamTag text="OWNER" tone="accent" /> : null}
            {personal ? null : (
              <Text testID="team-sharing-players" className="text-sm text-text-muted">
                <Text className={`font-mono-bold ${red ? 'text-danger' : 'text-text'}`}>{membersCount(shownCount, shownSeats)}</Text>
                {` ${membersWord(shownCount, shownSeats)}`}
              </Text>
            )}
            {/* Development builds: make it idle, or fill its seats with placeholder players. */}
            {__DEV__ && host && !personal ? <TeamDevMenu missionId={missionId} status={status} /> : null}
          </View>
        )}
        {hostedBy ? (
          <Text testID="team-hosted-by" numberOfLines={1} className="text-sm text-text-muted">
            {`${HOSTED_BY} `}
            <Text className="font-mono-bold text-text-body">{hostedBy}</Text>
          </Text>
        ) : null}
      </View>
      {panel}
    </>
  );
}

/** The server's reason a mission isn't running, as its tag shows it: idle and lapsed are STOPPED. */
const tagOf = (state: MissionSharing['state']): RunState => (state === 'not_started' ? 'not_started' : state === 'ended' ? 'ended' : state === 'running' ? 'running' : 'stopped');

/** Team's other buttons in the status cards (Use an Op Pass in amber, See plans); Start and End are the ShareButton. */
function SharingButton({ label, text, busy, primary = false, onPress }: { label: string; text: string; busy: boolean; primary?: boolean; onPress: () => void }) {
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityState={{ disabled: busy, busy }}
      disabled={busy}
      onPress={onPress}
      className={`h-12 items-center justify-center rounded-xl px-4 active:opacity-60 ${primary ? 'bg-accent' : 'border border-border bg-surface-raised'} ${busy ? 'opacity-50' : ''}`}>
      <Text className={`text-lg font-bold ${primary ? 'text-on-accent' : 'text-text'}`}>{text}</Text>
    </Pressable>
  );
}
