import { useNavigation, useRouter, type Href } from 'expo-router';
import { useRef, useState } from 'react';
import { ActivityIndicator, Pressable, Text, View } from 'react-native';

import { LinkGroup, type Link } from '@/components/menu/LinkGroup';
import { FormSheet } from '@/components/ui/FormSheet';
import { Icon } from '@/components/ui/Icon';
import { useObservable } from '@/hooks/use-observable';
import { useCommandContext } from '@/lib/db/command-context-provider';
import { notifySuccess } from '@/features/feedback/feedback';
import { leave } from '@/features/sharing/departures';
import { useMissionIntent } from '@/features/sharing/mission-intent';
import { useMissionRunState } from '@/features/sharing/mission-run';
import {
  END_CONFIRM,
  KEEP_A_COPY,
  LEAVE_MESSAGE,
  leaveMessages,
  LEAVE_WITHOUT_COPY,
  leaveTitle,
  SIGN_IN_TO_SHARE,
  sharingMessage,
  START_SHARING,
  STOP_SHARING,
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
import { observeMissionCategoryCounts, type CategoryCounts } from './repository';

/**
 * A mission's ⋯ on Missions, a form sheet (like the app menu): what can be done with it. Its host (or a mission only on
 * this phone): Start sharing, or Stop sharing and Show mission code while it's shared; then Team, Rename and Delete. A
 * member: Team and Leave. Rename edits the name in the sheet, and Stop sharing, Delete and Leave confirm in it; then it
 * slides away. Start sharing goes back for Missions to do; Team and the code open in the sheet's place.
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
  const run = useMissionRunState(missionId);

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
  // Stop sharing, Delete and Leave ask first here, in the sheet, then it slides away once done.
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
  const ready = mission !== null && role !== null && run !== null;
  const actions = missionActions(role ?? 'local');
  const hosts = role === 'owner' || role === 'local';
  const sharing = run === 'running';
  const links: Link[] = !ready
    ? []
    : [
        ...(hosts && !sharing ? [{ icon: 'broadcast' as const, title: START_SHARING, subtitle: 'Share it with your team', onPress: askStart }] : []),
        ...(role === 'owner' && sharing
          ? [
              { icon: 'qrcode' as const, title: 'Show mission code', subtitle: 'For your team to scan and join', onPress: () => open({ pathname: '/team/code/[missionId]', params: { missionId } }) },
              { icon: 'broadcast-off' as const, title: STOP_SHARING, subtitle: 'Everything is kept; start again any time', onPress: () => confirm('stop') },
            ]
          : []),
        { icon: 'account-group-outline', title: 'Team', subtitle: 'Members, invites and sharing', onPress: () => open({ pathname: '/team/[missionId]', params: { missionId } }) },
        ...(actions.rename ? [{ icon: 'pencil-outline' as const, title: 'Rename', subtitle: 'Give it a new name', onPress: startRename }] : []),
        ...(actions.remove === 'delete' ? [{ icon: 'trash-can-outline' as const, title: 'Delete', subtitle: 'Asks first; it can’t be undone', onPress: () => confirm('delete') }] : []),
        ...(actions.remove === 'leave' ? [{ icon: 'logout' as const, title: 'Leave', subtitle: 'Asks first; you can keep a copy', onPress: () => confirm('leave') }] : []),
      ];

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

  return (
    <FormSheet
      testID="mission-actions"
      title={newName !== null ? 'Rename mission' : step ? step.title : (mission?.name ?? shownName ?? '')}
      onClose={() => router.back()}
      closeButton={newName === null}
      // The code card and up to five rows run past a landscape screen.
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
        <View className="gap-4">
          {/* Shared (hosted or joined): its code, to send to someone who wants to join. */}
          {(role === 'owner' || role === 'member') && mission?.joinCode ? <MissionCodeCard mission={mission.name} code={mission.joinCode} /> : null}
          <LinkGroup links={links} />
        </View>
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
  const button = (label: string, onPress: () => void, look: string, text: string, arrow?: string) => (
    <Pressable
      key={label}
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityState={{ disabled: busy, busy }}
      disabled={busy}
      onPress={onPress}
      className={`flex-row items-center justify-center gap-2 rounded-xl px-4 py-3 active:opacity-60 ${look} ${busy ? 'opacity-50' : ''}`}>
      <Text className={`font-bold ${text}`}>{label}</Text>
      {arrow ? <Icon name="arrow-right" size={18} color={arrow} /> : null}
    </Pressable>
  );
  const accent = step.confirm.tone === 'accent';
  return (
    <View testID="mission-actions-confirm" className="gap-3 pb-2">
      <Text className="text-base text-text-muted">{step.message}</Text>
      {error ? <Text className="text-sm text-danger">{error}</Text> : null}
      <View className="mt-2 gap-3">
        {button(
          step.confirm.label,
          step.confirm.onPress,
          accent ? 'bg-accent' : 'bg-danger',
          accent ? 'text-on-accent' : 'text-text',
          step.confirm.arrow ? (accent ? colors['on-accent'] : colors.text) : undefined,
        )}
        {step.second ? button(step.second.label, step.second.onPress, 'bg-danger', 'text-text') : null}
        {button('Cancel', onCancel, 'border border-border bg-surface', 'text-text')}
      </View>
    </View>
  );
}
