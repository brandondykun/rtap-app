import { useNavigation, useRouter, type Href } from 'expo-router';
import { useEffect, useRef, useState } from 'react';
import { ActivityIndicator, Pressable, Text, useWindowDimensions, View } from 'react-native';
import { map } from 'rxjs';

import { LinkGroup, type Link } from '@/components/menu/LinkGroup';
import { FormSheet } from '@/components/ui/FormSheet';
import { Icon, type IconName } from '@/components/ui/Icon';
import { SheetConfirm, type SheetChoice, type SheetPoint } from '@/components/ui/SheetPoints';
import { useObservable } from '@/hooks/use-observable';
import { useCommandContext } from '@/lib/db/command-context-provider';
import { activeSubscription, formatDateTime } from '@/features/account/subscription';
import { notifySuccess } from '@/features/feedback/feedback';
import { keepOnThisDevice, leave } from '@/features/sharing/departures';
import { useMissionIntent } from '@/features/sharing/mission-intent';
import { TEAM_MENU } from '@/features/live/messages';
import { isLandscape } from '@/features/map/layout';
import { seatsAt, useMissionRun } from '@/features/sharing/mission-run';
import {
  DELETE_CONFIRM,
  END_CONFIRM,
  frozenWarning,
  KEEP_A_COPY,
  KEEP_ON_DEVICE,
  SUBSCRIBE_TO_SHARE,
  SUBSCRIBE_TO_SYNC,
  LEAVE_POINTS,
  leaveMessages,
  LEAVE_WITHOUT_COPY,
  leaveTitle,
  SEE_PLANS,
  SHARE_CAPTION,
  SIGN_IN_TO_SHARE,
  SIGN_IN_TO_SYNC,
  sharingMessage,
  SYNC_TO_CLOUD,
  syncingToast,
} from '@/features/sharing/messages';
import { missionActions, observeMissionAccess, type MissionAccess } from '@/features/sharing/roles';
import { useSharingAnswers } from '@/features/sharing/sharing-answers';
import { canStart, endMission } from '@/features/sharing/start-mission';
import { syncLeaveCopy, syncToCloud } from '@/features/sharing/sync-to-cloud';
import { observeTeamMission, type TeamMission } from '@/features/sharing/team-data';
import { MissionCodeCard } from '@/features/sharing/ui/MissionCodeCard';
import { useWaitingCount } from '@/features/sharing/use-invites';
import { useAccount } from '@/stores/account';
import { useToast } from '@/stores/toast';
import { useTheme } from '@/theme/ThemeProvider';

import { deleteMission, renameMission } from './commands';
import { MissionNameFields } from './MissionNameForm';
import { observeMissionSummaries, type MissionSummary } from './repository';
import { MissionSheetHeader, ShareActionButton, type ShareAction, type SheetShare } from './sheet/MissionSheetParts';

/**
 * A mission's ⋯ on Missions, a form sheet (like the app menu). Its picture, name and state (RUNNING, "You host ·
 * 4/300") at the top; a shared mission's code to send; Team (shared missions only), Rename and Delete (a member: Team and Leave),
 * with Sync to cloud for a mission only on this device or Keep on this device only for a synced personal one (and,
 * once nothing pays for it and no subscription holds, a warning of when it stops syncing); and its host's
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
  // Closed (✕, swiped away, or done): an answer that comes later (Sync to cloud can wait 30 s) navigates nowhere, as
  // the screen in front is no longer this sheet.
  const closed = useRef(false);
  useEffect(() => {
    // Mounted again (Strict Mode runs effects twice): open, unless it was closed on purpose.
    if (!leaving.current) closed.current = false;
    return () => {
      closed.current = true;
    };
  }, []);
  const close = () => {
    if (closed.current) return;
    closed.current = true;
    router.back();
  };
  const open = (to: Href) => {
    if (leaving.current || closed.current) return;
    leaving.current = true;
    closed.current = true;
    navigation.setOptions({ animation: 'none' });
    requestAnimationFrame(() => {
      router.back();
      router.push(to);
    });
  };
  // Start sharing goes back for Missions to do (it may open Plans or Start with…). Signed out, the sheet first says an
  // account is needed, with Sign in or create an account.
  const signedOut = useAccount((s) => s.user === null);
  // Signed in with a subscription or an Op Pass that can start this mission (as /me last said).
  const canShare = useAccount((s) => s.user !== null && canStart(s.user, missionId, Date.now()));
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
    // Nothing to share it with: the sheet says so, with See plans (Plans comes back and starts it once bought).
    if (!canShare) return confirm('subscribeShare');
    if (leaving.current) return;
    leaving.current = true;
    useMissionIntent.getState().ask(missionId, 'start');
    router.back();
  };
  // End sharing, Delete and Leave ask first here, in the sheet, then it slides away once done.
  const [confirming, setConfirming] = useState<Confirmable | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  // Sync to cloud's failure, under the rows (its own, so a confirm's or Rename's never shows there).
  const [syncError, setSyncError] = useState<string | null>(null);
  const confirm = (action: Confirmable) => {
    setError(null);
    setSyncError(null);
    setConfirming(action);
  };
  // Back to the rows from a confirm or Rename: its failure goes with it.
  const backToRows = () => {
    setError(null);
    setConfirming(null);
    setNewName(null);
  };
  // Done: it slides away, unless it was closed meanwhile (then nothing navigates: the screen in front isn't this sheet).
  const done = () => {
    notifySuccess();
    close();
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
    setSyncError(null);
    setNewName(mission?.name ?? '');
  };
  const saveName = () =>
    go(async () => {
      if (newName === null) return;
      const r = await renameMission(ctx, missionId, { name: newName });
      if (r.ok) return done();
      if (r.error === 'not_found') {
        close();
        return;
      }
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
        close();
        return;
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
        close();
        return;
      }
      if (!r.ok) return setError(r.error.message);
      // The copy, synced with a subscription, is on the account's other devices too (they make none of their own).
      if (r.value) void syncLeaveCopy(ctx, r.value).catch((e) => console.warn('[sharing] leave: copy not synced', e));
      done();
    });

  // Sync to cloud: needs a subscription (syncToCloud asks /me again for one first; without one the sheet says so, with
  // See plans); signed out, the sheet first asks to sign in.
  const subscribed = useAccount((s) => activeSubscription(s.user, Date.now()) !== null);
  const openPlans = () => open('/plans');
  // While it uploads (up to UPLOAD_WAIT_MS), its row says so.
  const [syncing, setSyncing] = useState(false);
  const sync = () => {
    if (signedOut) return confirm('signInSync');
    setSyncError(null);
    void go(async () => {
      let r: Awaited<ReturnType<typeof syncToCloud>>;
      // "Uploading…" only when it will upload: without a subscription here it is only asking /me again.
      setSyncing(subscribed);
      try {
        r = await syncToCloud(ctx, missionId);
      } catch (e) {
        console.error('[sharing] sync to cloud', e);
        r = { ok: false, error: { code: 'unknown', message: '' } };
      } finally {
        setSyncing(false);
      }
      if (r.ok) {
        // Said even when the sheet has closed meanwhile; then nothing navigates (the screen in front isn't this sheet).
        useToast.getState().show(syncingToast(name), 'info');
        if (closed.current) return;
        notifySuccess();
        return close();
      }
      if (closed.current) return;
      if (r.error.code === 'no_subscription') return confirm('subscribeSync');
      setSyncError(sharingMessage(r.error, 'sync'));
    });
  };
  const keepHere = () =>
    go(async () => {
      if (!myPublicId) return setError(sharingMessage({ code: 'not_authenticated', message: '' }, 'keepOnDevice'));
      const r = await keepOnThisDevice(ctx.db, missionId, myPublicId).catch((e: unknown) => {
        console.error('[sharing] keep on device', e);
        return null;
      });
      if (!r?.ok) {
        const err = r?.error ?? { code: 'unknown', message: '' };
        return setError(sharingMessage({ ...err, data: { ...err.data, name } }, 'keepOnDevice'));
      }
      done();
    });

  const role = access?.role ?? null;
  const ready = mission !== null && role !== null && runInfo !== null && summary !== undefined;
  const actions = missionActions(role ?? 'local');
  const hosts = role === 'owner' || role === 'local';
  const sharing = run === 'running';
  // The user's own mission on the server only to sync across their devices (never shared): personal, like one only here.
  const synced = role === 'owner' && mission?.syncOnly === true;
  const shared = (role === 'owner' && !synced) || role === 'member' || role === 'departing';
  // Frozen: nothing pays for it since then; it comes off the server 30 days after.
  // Not while a subscription holds: it pays for every mission of theirs (the server clears the mark at once too).
  const frozenUntil =
    role === 'owner' && !subscribed && mission?.uncoveredSince ? Date.parse(mission.uncoveredSince) + FROZEN_DAYS * 86_400_000 : null;
  // The time shown in "Live for …", moving on each minute while it runs.
  const [clock, setClock] = useState(Date.now);
  useEffect(() => {
    if (!sharing) return;
    const timer = setInterval(() => setClock(Date.now()), 30_000);
    return () => clearInterval(timer);
  }, [sharing]);
  // Join requests waiting on it for the user to answer: a count on Manage team, as on the map's menus.
  const waiting = useWaitingCount(missionId);
  const links: Link[] = !ready
    ? []
    : [
        ...(role === 'local' ? [{ icon: 'cloud-upload-outline' as const, title: SYNC_TO_CLOUD.title, subtitle: syncing ? SYNC_TO_CLOUD.busy : SYNC_TO_CLOUD.subtitle, onPress: sync }] : []),
        ...(synced ? [{ icon: 'cellphone-arrow-down' as const, title: KEEP_ON_DEVICE.title, subtitle: KEEP_ON_DEVICE.subtitle, onPress: () => confirm('keepOnDevice') }] : []),
        // A personal mission (only on this device, or synced to the user's own) has no team yet: Start sharing below
        // is the way in, so no Manage team row.
        ...(shared
          ? [
              {
                // Manage team, as the map menu and the Team menu's own button say it (and their icon).
                icon: 'account-cog-outline' as const,
                title: TEAM_MENU.manage,
                subtitle: 'Members, invites and code',
                count: waiting > 0 ? { value: waiting, label: TEAM_MENU.requestsWaiting(waiting), testID: 'mission-sheet-team-count' } : undefined,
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

  // The step's title on its own: the step's actions can close the sheet (they read `closed`), so the render reads only
  // what `confirming` says, and hands the step on whole (React's rules on refs).
  const stepTitle = confirming === null ? null : confirmTitle(confirming, name);
  const toPlans = (): Href => ({ pathname: '/plans', params: { start: missionId } });
  const step: ConfirmStep | null =
    confirming === 'signIn'
      ? {
          points: SIGN_IN_TO_SHARE.points(name),
          cancelLabel: SIGN_IN_TO_SHARE.cancel,
          confirm: { label: SIGN_IN_TO_SHARE.confirm, tone: 'accent', onPress: openSignIn, arrow: true },
        }
      : confirming === 'signInSync'
      ? {
          points: SIGN_IN_TO_SYNC.points(name),
          cancelLabel: SIGN_IN_TO_SYNC.cancel,
          confirm: { label: SIGN_IN_TO_SYNC.confirm, tone: 'accent', onPress: openSignIn, arrow: true },
        }
      : confirming === 'subscribeShare'
      ? {
          points: SUBSCRIBE_TO_SHARE.points(name),
          cancelLabel: SUBSCRIBE_TO_SHARE.cancel,
          confirm: { label: SUBSCRIBE_TO_SHARE.confirm, tone: 'accent', onPress: () => open(toPlans()), arrow: true },
        }
      : confirming === 'subscribeSync'
      ? {
          points: SUBSCRIBE_TO_SYNC.points,
          cancelLabel: SUBSCRIBE_TO_SYNC.cancel,
          confirm: { label: SUBSCRIBE_TO_SYNC.confirm, tone: 'accent', onPress: openPlans, arrow: true },
        }
      : confirming === 'keepOnDevice'
      ? {
          points: KEEP_ON_DEVICE.points,
          confirm: { label: KEEP_ON_DEVICE.confirm, tone: 'accent', icon: 'cellphone', onPress: () => void keepHere() },
        }
      : confirming === 'delete'
      ? {
          points: DELETE_CONFIRM.points(synced ? 'synced' : shared ? 'shared' : 'local'),
          confirm: { label: DELETE_CONFIRM.confirm, tone: 'danger', icon: 'trash-can-outline', onPress: () => void remove() },
        }
      : confirming === 'stop'
        ? { points: END_CONFIRM.points, confirm: { label: END_CONFIRM.confirm, tone: 'danger', icon: 'stop', onPress: () => void stopSharing() } }
        : confirming === 'leave'
          ? {
              points: LEAVE_POINTS,
              confirm: { label: KEEP_A_COPY, tone: 'accent', icon: 'content-copy', onPress: () => void leaveIt(true) },
              second: { label: LEAVE_WITHOUT_COPY, icon: 'logout', onPress: () => void leaveIt(false) },
            }
          : null;

  const warning = ready && frozenUntil !== null && Number.isFinite(frozenUntil) ? <FrozenWarning name={mission.name} until={frozenUntil} synced={synced} onPlans={() => openPlans()} /> : null;
  // A row's own failure (Sync to cloud), under the rows: what happened and what to do next.
  const rowsError = syncError && confirming === null && newName === null ? <Text className="text-sm text-danger">{syncError}</Text> : null;

  // The sheet's own view: its picture, name and state over the ✕ (the rename and confirm steps keep a plain title).
  const header =
    ready && newName === null && confirming === null ? <MissionSheetHeader missionId={missionId} name={mission.name} snapshot={summary?.snapshot ?? null} share={sheetShare} synced={synced} /> : undefined;
  return (
    <FormSheet
      testID="mission-actions"
      title={newName !== null ? 'Rename mission' : (stepTitle ?? mission?.name ?? shownName ?? '')}
      header={header}
      onClose={() => close()}
      // ✕ only on the rows: Rename and the confirm steps close with their own Cancel (or Not now).
      closeButton={newName === null && confirming === null}
      // The code, the rows and the main button run past a landscape screen.
      scroll>
      {newName !== null ? (
        <MissionNameFields
          name={newName}
          onChangeName={setNewName}
          submitLabel="Save"
          onSubmit={() => void saveName()}
          onCancel={backToRows}
          error={error}
        />
      ) : confirming !== null ? (
        <SheetConfirm testID="mission-actions-confirm" {...step!} error={error} busy={busy} onCancel={backToRows} />
      ) : ready ? (
        landscape && (actionKind !== null || codeCard !== null) ? (
          // Landscape: the main button and the code on the left, the rows on the right.
          <View testID="mission-sheet-columns" className="flex-row items-start gap-4">
            <View className="flex-1 gap-4">
              {actionKind !== null ? <ShareActionButton action={shareAction} short /> : null}
              {codeCard}
            </View>
            <View className="flex-1 gap-4">
              {warning}
              <LinkGroup links={links} compact />
              {rowsError}
            </View>
          </View>
        ) : (
          // Portrait: the code to send, the rows, then the main button with what it means.
          <View className="gap-4">
            {codeCard}
            {warning}
            <LinkGroup links={links} compact />
            {rowsError}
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

type Confirmable = 'signIn' | 'signInSync' | 'subscribeShare' | 'subscribeSync' | 'keepOnDevice' | 'stop' | 'delete' | 'leave';

/** A confirm step's title: the sheet's title while it asks. */
function confirmTitle(confirming: Confirmable, name: string): string {
  switch (confirming) {
    case 'signIn':
      return SIGN_IN_TO_SHARE.title;
    case 'signInSync':
      return SIGN_IN_TO_SYNC.title;
    case 'subscribeShare':
      return SUBSCRIBE_TO_SHARE.title;
    case 'subscribeSync':
      return SUBSCRIBE_TO_SYNC.title;
    case 'keepOnDevice':
      return KEEP_ON_DEVICE.confirmTitle;
    case 'delete':
      return DELETE_CONFIRM.title(name);
    case 'stop':
      return END_CONFIRM.title;
    case 'leave':
      return leaveTitle(name);
  }
}

/** How long a frozen mission stays on the server after nothing pays for it (the server's `uncovered_grace_days`). */
const FROZEN_DAYS = 30;

/** A frozen mission's warning, above its rows: when it comes off the server (personal or hosted), and See plans to keep it. */
function FrozenWarning({ name, until, synced, onPlans }: { name: string; until: number; synced: boolean; onPlans: () => void }) {
  const { colors } = useTheme();
  return (
    <View testID="mission-frozen-warning" className="flex-row items-start gap-3 rounded-xl border border-border bg-surface p-3">
      <Icon name="cloud-alert-outline" size={20} color={colors.accent} />
      <View className="flex-1 gap-2">
        <Text className="text-sm text-text-body">{frozenWarning(name, formatDateTime(until), synced)}</Text>
        <Pressable accessibilityRole="button" accessibilityLabel={SEE_PLANS} onPress={onPlans} className="self-start active:opacity-60">
          <Text className="text-sm font-bold text-accent">{SEE_PLANS}</Text>
        </Pressable>
      </View>
    </View>
  );
}
/** A confirm step, in place of the sheet's rows (a dialog over a sheet is unreliable on iOS): its points and choices. */
type ConfirmStep = { points: SheetPoint[]; confirm: SheetChoice; second?: { label: string; onPress: () => void; icon?: IconName }; cancelLabel?: string };
