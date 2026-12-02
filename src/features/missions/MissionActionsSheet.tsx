import { useNavigation, useRouter, type Href } from 'expo-router';
import { useEffect, useRef, useState } from 'react';
import { ActivityIndicator, Pressable, Text, useWindowDimensions, View } from 'react-native';
import { map } from 'rxjs';

import { LinkGroup, type Link } from '@/components/menu/LinkGroup';
import { FormSheet } from '@/components/ui/FormSheet';
import { Icon } from '@/components/ui/Icon';
import { useObservable } from '@/hooks/use-observable';
import { useCommandContext } from '@/lib/db/command-context-provider';
import { notifySuccess } from '@/features/feedback/feedback';
import { leave } from '@/features/sharing/departures';
import { useMissionIntent } from '@/features/sharing/mission-intent';
import { isLandscape } from '@/features/map/layout';
import { seatsAt, useMissionRun } from '@/features/sharing/mission-run';
import {
  END_CONFIRM,
  KEEP_A_COPY,
  LEAVE_MESSAGE,
  leaveMessages,
  LEAVE_WITHOUT_COPY,
  leaveTitle,
  SHARE_CAPTION,
  SIGN_IN_TO_SHARE,
  sharingMessage,
} from '@/features/sharing/messages';
import { missionActions, observeMissionAccess, type MissionAccess } from '@/features/sharing/roles';
import { useSharingAnswers } from '@/features/sharing/sharing-answers';
import { endMission } from '@/features/sharing/start-mission';
import { observeTeamMission, type TeamMission } from '@/features/sharing/team-data';
import { MissionCodeCard } from '@/features/sharing/ui/MissionCodeCard';
import { useAccount } from '@/stores/account';
import { useToast } from '@/stores/toast';
import { useTheme } from '@/theme/ThemeProvider';

import { deleteMission, renameMission } from './commands';
import { MissionNameFields } from './MissionNameForm';
import { formatCategoryCounts } from './format';
import { observeMissionCategoryCounts, observeMissionSummaries, type CategoryCounts, type MissionSummary } from './repository';
import { MissionSheetHeader, ShareActionButton, type ShareAction, type SheetShare } from './sheet/MissionSheetParts';

/**
 * A mission's ⋯ on Missions, a form sheet (like the app menu). Its picture, name and state (RUNNING, "You host ·
 * 4/300") at the top; a shared mission's code to send; Team (shared missions only), Rename and Delete (a member: Team and Leave); and its host's
 * main button, Start sharing, or End sharing with how long it has been live. Portrait stacks them; landscape puts the
 * button and code on the left, the rows on the right. Rename edits the name in the sheet, and End sharing, Delete and
 * Leave confirm in it; then it slides away. Start sharing goes back for Missions to do; Team opens in the sheet's place.
 */
/** `name`: the mission's name as the card showed it, for the title until the mission is read (never a stand-in). */
export function MissionActionsSheet({ missionId, name: shownName }: { missionId: string; name?: string }) {
  const ctx = useCommandContext();
  const router = useRouter();
  const navigation = useNavigation();
  const { colors } = useTheme();
  const myPublicId = useAccount((s) => s.user?.public_id ?? null);
  const mission = useObservable<TeamMission | null>(() => observeTeamMission(ctx.db, missionId), null, [ctx, missionId]);
  const access = useObservable<MissionAccess | null>(() => observeMissionAccess(ctx.db, missionId, myPublicId), null, [ctx, missionId, myPublicId]);
  const runInfo = useMissionRun(missionId);
  const run = runInfo?.state ?? null;
  // Its map picture, for the header (undefined until read).
  const summary = useObservable<MissionSummary | null | undefined>(
    () => observeMissionSummaries(ctx.db).pipe(map((list) => list.find((m) => m.id === missionId) ?? null)),
    undefined,
    [ctx, missionId],
  );
  const { width, height } = useWindowDimensions();
  const landscape = isLandscape(width, height);

  // As the app menu does: the sheet goes at once, without its slide down, and the screen opens in its place.
  const leaving = useRef(false);
  const open = (to: Href) => {
    if (leaving.current) return;
    leaving.current = true;
    navigation.setOptions({ animation: 'none' });
    requestAnimationFrame(() => {
      router.back();
      router.push(to);
    });
  };
  // Start sharing goes back for Missions to do (it may open Plans or Start with…). Signed out, the sheet first says an
  // account is needed, with Sign in or create an account.
  const signedOut = useAccount((s) => s.user === null);
  // Sign in opens in the sheet's place, as Team does (the busy state, not the ref, keeps it to one tap).
  const openSignIn = () => {
    if (busy) return;
    setBusy(true);
    navigation.setOptions({ animation: 'none' });
    requestAnimationFrame(() => {
      router.back();
      router.push({ pathname: '/account/sign-in', params: { from: 'menu' } });
    });
  };
  const askStart = () => {
    if (signedOut) return confirm('signIn');
    if (leaving.current) return;
    leaving.current = true;
    useMissionIntent.getState().ask(missionId, 'start');
    router.back();
  };
  // End sharing, Delete and Leave ask first here, in the sheet, then it slides away once done.
  const [confirming, setConfirming] = useState<Confirmable | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const counts = useObservable<CategoryCounts | null>(() => observeMissionCategoryCounts(ctx.db, missionId), null, [ctx, missionId]);
  const confirm = (action: Confirmable) => {
    setError(null);
    setConfirming(action);
  };
  const done = () => {
    notifySuccess();
    router.back();
  };
  const go = async (fn: () => Promise<void>) => {
    if (busy) return;
    setBusy(true);
    setError(null);
    try {
      await fn();
    } finally {
      setBusy(false);
    }
  };
  const name = mission?.name ?? 'this mission';
  // Rename, in the sheet too: the name field in place of the rows; Cancel goes back to them.
  const [newName, setNewName] = useState<string | null>(null);
  const startRename = () => {
    setError(null);
    setNewName(mission?.name ?? '');
  };
  const saveName = () =>
    go(async () => {
      if (newName === null) return;
      const r = await renameMission(ctx, missionId, { name: newName });
      if (r.ok) return done();
      if (r.error === 'not_found') return router.back();
      setError(r.error === 'invalid_name' ? 'Enter a mission name.' : 'Could not rename the mission. Try again.');
    });
  const stopSharing = () =>
    go(async () => {
      const r = await endMission(missionId).catch(() => null);
      if (!r?.ok) return setError(sharingMessage(r?.error ?? { code: 'unknown', message: '' }, 'end'));
      useSharingAnswers.getState().publish(missionId, r.value);
      done();
    });
  const remove = () =>
    go(async () => {
      const r = await deleteMission(ctx, missionId);
      if (r.ok) return done();
      if (r.error === 'not_found') {
        return router.back();
      }
      setError('Could not delete the mission. Try again.');
    });
  const leaveIt = (keepCopy: boolean) =>
    go(async () => {
      let r: Awaited<ReturnType<typeof leave>>;
      try {
        r = await leave(ctx.db, missionId, myPublicId, { keepCopy });
      } catch (e) {
        console.error('[sharing] leave', e);
        return setError(leaveMessages.unexpected(name));
      }
      // No longer in it (the mission is now hidden): nothing to confirm, so the sheet goes and a toast says so.
      if (!r.ok && r.error.code === 'not_found') {
        useToast.getState().show(r.error.message, 'info');
        return router.back();
      }
      if (!r.ok) return setError(r.error.message);
      done();
    });

  const role = access?.role ?? null;
  const ready = mission !== null && role !== null && runInfo !== null && summary !== undefined;
  const actions = missionActions(role ?? 'local');
  const hosts = role === 'owner' || role === 'local';
  const sharing = run === 'running';
  const shared = role === 'owner' || role === 'member' || role === 'departing';
  // The time shown in "Live for …", moving on each minute while it runs.
  const [clock, setClock] = useState(Date.now);
  useEffect(() => {
    if (!sharing) return;
    const timer = setInterval(() => setClock(Date.now()), 30_000);
    return () => clearInterval(timer);
  }, [sharing]);
  const links: Link[] = !ready
    ? []
    : [
        // A mission only on this device has no team yet: Start sharing below is the way in, so no Team row.
        ...(shared
          ? [
              {
                icon: 'account-group-outline' as const,
                title: 'Team',
                subtitle: 'Members, invites and code',
                onPress: () => open({ pathname: '/team/[missionId]', params: { missionId } }),
              },
            ]
          : []),
        ...(actions.rename ? [{ icon: 'pencil-outline' as const, title: 'Rename', subtitle: 'Give it a new name', onPress: startRename }] : []),
        ...(actions.remove === 'delete' ? [{ icon: 'trash-can-outline' as const, title: 'Delete', subtitle: 'Delete this mission', onPress: () => confirm('delete'), tone: 'danger' as const }] : []),
        ...(actions.remove === 'leave' ? [{ icon: 'logout' as const, title: 'Leave', subtitle: 'Asks first; you can keep a copy', onPress: () => confirm('leave'), tone: 'danger' as const }] : []),
      ];
  // The host's main action: Start sharing (with what it means), or End sharing while it runs. None for a member.
  const actionKind: ShareAction['kind'] | null = !ready ? null : role === 'owner' && sharing ? 'stop' : hosts ? 'start' : null;
  const shareAction: ShareAction =
    actionKind === 'stop'
      ? { kind: 'stop', since: runInfo?.run.startedAt ?? null, now: Math.max(clock, runInfo?.now ?? 0), onPress: () => confirm('stop') }
      : { kind: 'start', caption: run === 'ended' ? SHARE_CAPTION.ended : run === 'stopped' ? SHARE_CAPTION.stopped : SHARE_CAPTION.notStarted, onPress: askStart };
  const sheetShare: SheetShare | null =
    ready && shared
      ? {
          run: runInfo.state,
          host: role === 'owner' ? null : (access?.members.find((m) => m.isOwner)?.callsign ?? '') || null,
          members: access?.members.length ?? 0,
          seats: seatsAt(runInfo.run, runInfo.now),
        }
      : null;
  const codeCard = ready && shared && mission.joinCode ? <MissionCodeCard mission={mission.name} code={mission.joinCode} /> : null;

  const step: ConfirmStep | null =
    confirming === 'signIn'
      ? {
          title: SIGN_IN_TO_SHARE.title,
          message: SIGN_IN_TO_SHARE.message(name),
          confirm: { label: SIGN_IN_TO_SHARE.confirm, tone: 'accent', onPress: openSignIn, arrow: true },
        }
      : confirming === 'delete'
      ? {
          title: 'Delete mission?',
          message: `Delete ${name}${counts ? ` and its ${formatCategoryCounts(counts, ' and ')}` : ''}? This can't be undone.`,
          confirm: { label: 'Delete', tone: 'danger', onPress: () => void remove() },
        }
      : confirming === 'stop'
        ? { title: END_CONFIRM.title, message: END_CONFIRM.message, confirm: { label: END_CONFIRM.confirm, tone: 'danger', onPress: () => void stopSharing() } }
        : confirming === 'leave'
          ? {
              title: leaveTitle(name),
              message: LEAVE_MESSAGE,
              confirm: { label: KEEP_A_COPY, tone: 'accent', onPress: () => void leaveIt(true) },
              second: { label: LEAVE_WITHOUT_COPY, onPress: () => void leaveIt(false) },
            }
          : null;

  // The sheet's own view: its picture, name and state over the ✕ (the rename and confirm steps keep a plain title).
  const header =
    ready && newName === null && !step ? <MissionSheetHeader missionId={missionId} name={mission.name} snapshot={summary?.snapshot ?? null} share={sheetShare} /> : undefined;
  return (
    <FormSheet
      testID="mission-actions"
      title={newName !== null ? 'Rename mission' : step ? step.title : (mission?.name ?? shownName ?? '')}
      header={header}
      onClose={() => router.back()}
      closeButton={newName === null}
      // The code, the rows and the main button run past a landscape screen.
      scroll>
      {newName !== null ? (
        <MissionNameFields
          name={newName}
          onChangeName={setNewName}
          submitLabel="Save"
          onSubmit={() => void saveName()}
          onCancel={() => setNewName(null)}
          error={error}
        />
      ) : step ? (
        <SheetConfirm step={step} error={error} busy={busy} onCancel={() => setConfirming(null)} />
      ) : ready ? (
        landscape && (actionKind !== null || codeCard !== null) ? (
          // Landscape: the main button and the code on the left, the rows on the right.
          <View testID="mission-sheet-columns" className="flex-row items-start gap-4">
            <View className="flex-1 gap-4">
              {actionKind !== null ? <ShareActionButton action={shareAction} short /> : null}
              {codeCard}
            </View>
            <View className="flex-1">
              <LinkGroup links={links} compact />
            </View>
          </View>
        ) : (
          // Portrait: the code to send, the rows, then the main button with what it means.
          <View className="gap-4">
            {codeCard}
            <LinkGroup links={links} compact />
            {actionKind !== null ? <ShareActionButton action={shareAction} /> : null}
          </View>
        )
      ) : (
        <View className="items-center py-6">
          <ActivityIndicator color={colors['text-muted']} />
        </View>
      )}
    </FormSheet>
  );
}

type Confirmable = 'signIn' | 'stop' | 'delete' | 'leave';
type ConfirmStep = {
  title: string;
  message: string;
  /** `arrow`: it opens another screen (Sign in), so an arrow follows its label. */
  confirm: { label: string; tone: 'danger' | 'accent'; onPress: () => void; arrow?: boolean };
  /** A second way to go ahead (red), under the confirm: Leave without a copy. */
  second?: { label: string; onPress: () => void };
};

/**
 * The sheet's confirm step, in place of its rows (a dialog over a sheet is unreliable on iOS): what will happen, the
 * confirm (red, or amber for a choice that isn't destructive), any second way to go ahead, and Cancel back to the rows.
 * Like ConfirmDialog's buttons; a failure shows under the message and the step stays to retry.
 */
function SheetConfirm({ step, error, busy, onCancel }: { step: ConfirmStep; error: string | null; busy: boolean; onCancel: () => void }) {
  const { colors } = useTheme();
  // Two choices sit side by side, Cancel then the confirm (as ConfirmDialog); with a second way to go ahead, they stack.
  const side = !step.second;
  const button = (label: string, onPress: () => void, look: string, text: string, arrow?: string) => (
    <Pressable
      key={label}
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityState={{ disabled: busy, busy }}
      disabled={busy}
      onPress={onPress}
      className={`flex-row items-center justify-center gap-2 rounded-xl px-4 py-3 active:opacity-60 ${side ? 'flex-1' : ''} ${look} ${busy ? 'opacity-50' : ''}`}>
      <Text className={`font-bold ${text}`}>{label}</Text>
      {arrow ? <Icon name="arrow-right" size={18} color={arrow} /> : null}
    </Pressable>
  );
  const accent = step.confirm.tone === 'accent';
  const confirmButton = button(
    step.confirm.label,
    step.confirm.onPress,
    accent ? 'bg-accent' : 'bg-danger-strong',
    accent ? 'text-on-accent' : 'text-text',
    step.confirm.arrow ? (accent ? colors['on-accent'] : colors.text) : undefined,
  );
  return (
    <View testID="mission-actions-confirm" className="gap-3 pb-2">
      <Text className="text-base text-text-muted">{step.message}</Text>
      {error ? <Text className="text-sm text-danger">{error}</Text> : null}
      {side ? (
        <View className="mt-2 flex-row gap-3">
          {button('Cancel', onCancel, 'border border-border bg-surface', 'text-text')}
          {confirmButton}
        </View>
      ) : (
        <View className="mt-2 gap-3">
          {confirmButton}
          {step.second ? button(step.second.label, step.second.onPress, 'bg-danger-strong', 'text-text') : null}
          {button('Cancel', onCancel, 'border border-border bg-surface', 'text-text')}
        </View>
      )}
    </View>
  );
}
