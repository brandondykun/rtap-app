import { useIsFocused, useRouter } from 'expo-router';
import { useEffect, useRef, useState, type ReactNode } from 'react';
import { ActivityIndicator, RefreshControl, ScrollView, Text, useWindowDimensions, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { MenuButton } from '@/components/menu/MenuButton';
import { MenuSection } from '@/components/menu/MenuSection';
import { MenuToggle } from '@/components/menu/MenuToggle';
import { ConfirmDialog } from '@/components/ui/ConfirmDialog';
import { Icon } from '@/components/ui/Icon';
import { ScreenHeader } from '@/components/ui/ScreenHeader';
import { TextField } from '@/components/ui/TextField';
import { Toast } from '@/components/ui/Toast';
import { isLandscape } from '@/features/map/layout';
import { localNote, localReason } from '@/features/sync/menus/ActivityMenu';
import { useObservable } from '@/hooks/use-observable';
import { useCommandContext } from '@/lib/db/command-context-provider';
import { useAccount } from '@/stores/account';
import { openAccount, usePhoneAccounts } from '@/stores/phone-accounts';
import { useToast } from '@/stores/toast';
import { useTheme } from '@/theme/ThemeProvider';

import { approveRequest, cancelInvite, declineRequest, inviteUser, removeMember, resetJoinCode, setMembersCanInvite, type SharingResult } from './api';
import { formatMissionCode, formatPersonCode, parseCode } from './codes';
import { leave } from './departures';
import {
  DEPARTING,
  forceRemoveConfirm,
  inviteSent,
  KEEP_A_COPY,
  LEAVE_MESSAGE,
  leaveMessages,
  LEAVE_WITHOUT_COPY,
  leaveTitle,
  NOT_A_PUBLIC_ID,
  NOT_UPLOADED,
  RESET_CODE_CONFIRM,
  sharingMessage,
  TRY_AGAIN,
  UPDATING_INVITES,
  type SharingAction,
} from './messages';
import { openScanner } from './open-scanner';
import { observeMissionAccess, type Member, type MissionAccess } from './roles';
import { observeTeamMission, useTeamLists, type TeamMission } from './team-data';
import { QrCode } from './ui/QrCode';

/** Shows a failure (what happened and what to do, for `action`) as a toast; whether it went through. */
const showError = (action: SharingAction, result: SharingResult<unknown>): boolean => {
  if (!result.ok) useToast.getState().show(sharingMessage(result.error, action));
  return result.ok;
};

/** Readable line length on wide (landscape, tablet) screens, as on About. */
const MAX_CONTENT_WIDTH = 720;

/**
 * Manage team: the full-screen hub for who is in the mission and how others join it, opened from the menu's Team row.
 * Any active member sees the mission's QR code and its members; the owner also resets the code, turns "Members can
 * invite" on or off, and removes members; approvers (the owner, or any member while the switch is on) see and answer
 * join requests, see pending invites and invite by scan or typed ID; a member can leave, keeping a copy or not.
 * Requests, invites and the code come from the server (on open, every 15 s and on pull-to-refresh); the members and the
 * switch come through sync. A file that doesn't sync says why instead; a mission not uploaded yet says it syncs first.
 */
export function TeamScreen({ missionId }: { missionId: string }) {
  const ctx = useCommandContext();
  const insets = useSafeAreaInsets();
  const { colors } = useTheme();
  const user = useAccount((s) => s.user);
  const phoneAccount = usePhoneAccounts((s) => openAccount(s));
  const myPublicId = user?.public_id ?? null;
  const [openedAt] = useState(Date.now);
  const access = useObservable<MissionAccess | null>(() => observeMissionAccess(ctx.db, missionId, myPublicId), null, [ctx, missionId, myPublicId]);
  const mission = useObservable<TeamMission | null>(() => observeTeamMission(ctx.db, missionId), null, [ctx, missionId]);

  const active = ctx.synced && (access?.role === 'owner' || access?.role === 'member');
  const lists = useTeamLists(missionId, active, active && !!access?.canInvite);
  const name = mission?.name ?? '';
  const focused = useIsFocused();
  const { width, height } = useWindowDimensions();

  // Back on top (from the scanner, after an invite): ask again at once rather than at the next timed refresh. Only the
  // change from covered to on top counts; opening already asks.
  const { reload } = lists;
  const wasFocused = useRef(focused);
  useEffect(() => {
    if (focused && !wasFocused.current && active) void reload();
    wasFocused.current = focused;
  }, [focused, active, reload]);

  let body: ReactNode;
  if (!ctx.synced) {
    body = <Note text={localNote(localReason({ user, openAccount: phoneAccount, now: openedAt }), 0)} />;
  } else if (!access || !mission) {
    body = null;
  } else if (access.role === 'local') {
    body = <Note text={NOT_UPLOADED} />;
  } else if (access.role === 'departing') {
    body = <Note text={DEPARTING} />;
  } else {
    body = (
      <TeamPanel missionId={missionId} missionName={name} myPublicId={myPublicId ?? ''} access={access} membersCanInvite={mission.membersCanInvite} lists={lists} />
    );
  }

  return (
    <View className="flex-1 bg-surface">
      <ScreenHeader id="team" title="Team" />
      <ScrollView
        testID="team-scroll"
        keyboardShouldPersistTaps="handled"
        contentContainerStyle={{ paddingTop: 8, paddingBottom: insets.bottom + 24, paddingLeft: insets.left, paddingRight: insets.right }}
        refreshControl={active ? <RefreshControl refreshing={lists.refreshing} onRefresh={() => void lists.refresh()} tintColor={colors['text-muted']} /> : undefined}>
        <View className="w-full self-center" style={{ maxWidth: MAX_CONTENT_WIDTH }}>
          {name ? (
            <Text testID="team-mission-name" numberOfLines={2} className="px-4 pb-4 text-xl font-semibold text-text">
              {name}
            </Text>
          ) : null}
          {body}
        </View>
      </ScrollView>
      {/* Its own toasts (an invite sent from the scanner, a removal that failed) show while it is the screen on top. */}
      {focused ? <Toast top={insets.top + 8} landscape={isLandscape(width, height)} /> : null}
    </View>
  );
}

/** What the screen couldn't load, why and what to do, with Try again. */
function LoadError({ text, busy, onTryAgain }: { text: string; busy: boolean; onTryAgain: () => void }) {
  return (
    <View className="gap-3 px-4 pb-4">
      <Text className="text-sm text-danger">{text}</Text>
      <MenuButton compact label={TRY_AGAIN} icon="refresh" onPress={onTryAgain} disabled={busy} />
    </View>
  );
}

function Note({ text }: { text: string }) {
  return (
    <View className="px-4 pb-4">
      <Text className="text-sm text-text-muted">{text}</Text>
    </View>
  );
}

type PanelProps = {
  missionId: string;
  missionName: string;
  myPublicId: string;
  access: MissionAccess;
  membersCanInvite: boolean;
  lists: ReturnType<typeof useTeamLists>;
};

type Confirm = { kind: 'reset' } | { kind: 'force'; member: Member } | { kind: 'leave' };

const CONFIRM_TITLE = { reset: 'Reset code', force: 'Force remove' } as const;
const CONFIRM_LABEL = { reset: 'Reset', force: 'Force remove', leave: KEEP_A_COPY } as const;

function TeamPanel({ missionId, missionName, myPublicId, access, membersCanInvite, lists }: PanelProps) {
  const ctx = useCommandContext();
  const router = useRouter();
  const { colors } = useTheme();
  const owner = access.role === 'owner';
  const approver = access.canInvite;
  const [confirm, setConfirm] = useState<Confirm | null>(null);
  const [confirmError, setConfirmError] = useState<string | null>(null);
  const leaving = useRef(false);

  const askConfirm = (c: Confirm) => {
    setConfirmError(null);
    setConfirm(c);
  };
  const runConfirm = async () => {
    if (!confirm) return;
    if (confirm.kind === 'reset') {
      const r = await resetJoinCode(missionId);
      if (!r.ok) return setConfirmError(sharingMessage(r.error, 'resetCode'));
      lists.setCode(r.value);
    } else if (confirm.kind === 'leave') {
      return runLeave(true);
    } else {
      const r = await removeMember(missionId, confirm.member.publicId, true);
      // Already gone: nothing left to confirm, so the dialog closes and a toast says so.
      if (!r.ok && r.error.code !== 'not_found') return setConfirmError(sharingMessage(r.error, 'remove'));
      if (!r.ok) showError('remove', r);
    }
    setConfirm(null);
  };

  // A copy, if kept, is made first and stays if leaving fails. Left, the copy is the mission to be in; with none, Missions.
  // Either way Team and the left mission's map close: back to the Missions list, and on to the copy when there is one.
  const toMissions = (copyId: string | null) => {
    router.dismissTo('/');
    if (copyId) router.push({ pathname: '/missions/[missionId]', params: { missionId: copyId } });
  };
  const runLeave = async (keepCopy: boolean) => {
    if (leaving.current) return;
    leaving.current = true;
    setConfirmError(null);
    let r: Awaited<ReturnType<typeof leave>>;
    try {
      r = await leave(ctx.db, missionId, myPublicId, { keepCopy });
    } catch (error) {
      console.error('[sharing] leave', error);
      return setConfirmError(leaveMessages.unexpected(missionName));
    } finally {
      leaving.current = false;
    }
    // No longer in it (the mission is now hidden): nothing to confirm, so the dialog closes, a toast says so, and Team
    // leaves the mission for the Missions list.
    if (!r.ok && r.error.code === 'not_found') {
      useToast.getState().show(r.error.message, 'info');
      setConfirm(null);
      toMissions(null);
      return;
    }
    if (!r.ok) return setConfirmError(r.error.message);
    setConfirm(null);
    toMissions(r.value ?? null);
  };

  const answer = async (action: SharingAction, send: Promise<SharingResult<unknown>>) => {
    showError(action, await send);
    await lists.refresh();
  };

  return (
    <View>
      <CodeSection code={lists.code} failed={lists.codeFailed && !lists.refreshing} owner={owner} onReset={() => askConfirm({ kind: 'reset' })} />
      <SwitchSection missionId={missionId} owner={owner} synced={membersCanInvite} />
      {lists.error ? <LoadError text={lists.error} busy={lists.refreshing} onTryAgain={() => void lists.refresh()} /> : null}
      {approver && lists.requests.length > 0 ? (
        <MenuSection label={`Requests (${lists.requests.length})`}>
          {lists.requests.map((r) => (
            <PersonRow key={r.id} title={r.callsign || r.public_id}>
              <MenuButton compact label={`Decline ${r.callsign || r.public_id}`} text="Decline" icon="close" onPress={() => void answer('declineRequest', declineRequest(missionId, r.id))} />
              <MenuButton compact label={`Approve ${r.callsign || r.public_id}`} text="Approve" icon="check" onPress={() => void answer('approve', approveRequest(missionId, r.id))} />
            </PersonRow>
          ))}
        </MenuSection>
      ) : null}
      <MenuSection label={`Members (${access.members.length})`}>
        {access.members.map((m) => (
          <MemberRow key={m.publicId} member={m} canRemove={owner && !m.isOwner} onRemove={() => void removeMember(missionId, m.publicId, false).then((r) => showError('remove', r))} onForceRemove={() => askConfirm({ kind: 'force', member: m })} />
        ))}
      </MenuSection>
      {approver && (lists.invites.length > 0 || lists.updating) ? (
        <MenuSection label={`Pending invites (${lists.invites.length})`}>
          {lists.updating ? (
            <View testID="team-invites-updating" className="min-h-10 flex-row items-center gap-2">
              <ActivityIndicator color={colors['text-muted']} />
              <Text className="text-sm text-text-muted">{UPDATING_INVITES}</Text>
            </View>
          ) : null}
          {lists.invites.map((i) => {
            const who = i.invited_user.preferred_callsign || i.invited_user.public_id;
            return (
              <PersonRow key={i.id} title={who}>
                <MenuButton compact label={`Cancel invite to ${who}`} text="Cancel" icon="close" onPress={() => void answer('cancelInvite', cancelInvite(missionId, i.id))} />
              </PersonRow>
            );
          })}
        </MenuSection>
      ) : null}
      {approver ? <InviteSection missionId={missionId} onInvited={() => void lists.reload()} /> : null}
      {access.role === 'member' ? (
        <MenuSection label="Leave">
          <MenuButton compact label="Leave mission" text="Leave mission" icon="logout" onPress={() => askConfirm({ kind: 'leave' })} />
        </MenuSection>
      ) : null}
      <ConfirmDialog
        visible={confirm !== null}
        title={confirm ? (confirm.kind === 'leave' ? leaveTitle(missionName) : CONFIRM_TITLE[confirm.kind]) : ''}
        message={confirmMessage(confirm, missionName)}
        confirmLabel={confirm ? CONFIRM_LABEL[confirm.kind] : ''}
        tone={confirm?.kind === 'leave' ? 'accent' : 'danger'}
        secondaryLabel={confirm?.kind === 'leave' ? LEAVE_WITHOUT_COPY : undefined}
        onSecondary={confirm?.kind === 'leave' ? () => void runLeave(false) : undefined}
        error={confirmError}
        onConfirm={() => void runConfirm()}
        onCancel={() => setConfirm(null)}
      />
    </View>
  );
}

function confirmMessage(confirm: Confirm | null, missionName: string): string {
  if (!confirm) return '';
  if (confirm.kind === 'reset') return RESET_CODE_CONFIRM;
  if (confirm.kind === 'leave') return LEAVE_MESSAGE;
  return forceRemoveConfirm(memberName(confirm.member), missionName);
}

/** A member's name: their callsign, or their public ID when they have none. */
const memberName = (member: Member) => member.callsign || member.publicId;

/**
 * The mission's QR code, for someone to scan and ask to join; the owner can reset it. While it loads, a spinner; when it
 * couldn't load, a crossed-out code (the reason and Try again are in the error line under the switch).
 */
function CodeSection({ code, failed, owner, onReset }: { code: string | null; failed: boolean; owner: boolean; onReset: () => void }) {
  const { colors } = useTheme();
  return (
    <MenuSection label="Mission code">
      <View className="flex-row items-center gap-4">
        {code ? (
          <QrCode testID="team-qr" value={formatMissionCode(code)} size={128} label="Mission code" />
        ) : failed ? (
          <View
            testID="team-code-failed"
            accessible
            accessibilityLabel="Mission code didn't load"
            className="h-36 w-36 items-center justify-center rounded-lg border border-border">
            <Icon name="qrcode-remove" size={40} color={colors['text-muted']} />
          </View>
        ) : (
          <View className="h-36 w-36 items-center justify-center rounded-lg border border-border">
            <ActivityIndicator testID="team-code-loading" color={colors['text-muted']} />
          </View>
        )}
        <View className="flex-1 gap-3">
          <Text className="text-sm text-text-muted">Scan to request to join</Text>
          {owner ? <MenuButton compact label="Reset code" icon="refresh" onPress={onReset} disabled={!code} /> : null}
        </View>
      </View>
    </MenuSection>
  );
}

/** "Members can invite": the owner's switch; everyone else sees its state. Held as set until sync brings it back. */
function SwitchSection({ missionId, owner, synced }: { missionId: string; owner: boolean; synced: boolean }) {
  // What the owner set, shown until sync brings any change to the switch (theirs, or a newer one from another phone).
  const [pending, setPending] = useState<{ value: boolean; from: boolean } | null>(null);
  const shown = pending && pending.from === synced ? pending.value : synced;
  const change = async (on: boolean) => {
    setPending({ value: on, from: synced });
    if (!showError('setSwitch', await setMembersCanInvite(missionId, on))) setPending(null);
  };
  return (
    <View className="px-4 pb-4">
      {owner ? (
        <MenuToggle label="Members can invite" value={shown} onValueChange={(on) => void change(on)} />
      ) : (
        <Text className="text-base text-text">{`Members can invite: ${synced ? 'on' : 'off'}`}</Text>
      )}
    </View>
  );
}

function PersonRow({ title, children }: { title: string; children?: ReactNode }) {
  return (
    <View className="min-h-10 flex-row items-center gap-2">
      <Text numberOfLines={1} className="flex-1 font-mono-bold text-base text-text">
        {title}
      </Text>
      {children}
    </View>
  );
}

/** A member; the owner's ⋯ on anyone else shows Remove (they keep a copy) and Force remove (deleted from their phone). */
function MemberRow({ member, canRemove, onRemove, onForceRemove }: { member: Member; canRemove: boolean; onRemove: () => void; onForceRemove: () => void }) {
  const [open, setOpen] = useState(false);
  const who = memberName(member);
  return (
    <View className="gap-2">
      <PersonRow title={member.isOwner ? `${who} (owner)` : who}>
        {canRemove ? <MenuButton compact iconOnly active={open} label={`More for ${who}`} icon="dots-horizontal" onPress={() => setOpen((o) => !o)} /> : null}
      </PersonRow>
      {canRemove && open ? (
        <View className="flex-row justify-end gap-2">
          <MenuButton compact label={`Remove ${who}`} text="Remove" icon="account-remove-outline" onPress={onRemove} />
          <MenuButton compact label={`Force remove ${who}`} text="Force remove" icon="delete-outline" onPress={onForceRemove} />
        </View>
      ) : null}
    </View>
  );
}

/** Invite: scan a teammate's code, or type their public ID (trimmed and uppercased before it's checked). */
function InviteSection({ missionId, onInvited }: { missionId: string; onInvited: () => void }) {
  const [typing, setTyping] = useState(false);
  const [text, setText] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [sending, setSending] = useState(false);

  const send = async () => {
    if (sending) return;
    const scanned = parseCode(formatPersonCode(text.trim().toUpperCase()));
    if (scanned.kind !== 'person') return setError(NOT_A_PUBLIC_ID);
    setError(null);
    setSending(true);
    const r = await inviteUser(missionId, scanned.publicId);
    setSending(false);
    if (!r.ok) return setError(sharingMessage(r.error, 'invite'));
    setText('');
    setTyping(false);
    useToast.getState().show(inviteSent(r.value.invited_user?.preferred_callsign || scanned.publicId), 'info');
    onInvited();
  };

  return (
    <MenuSection label="Invite">
      <View className="flex-row gap-2">
        <View className="flex-1">
          <MenuButton compact label="Invite by scanning a code" text="Scan code" icon="qrcode-scan" onPress={() => openScanner('person', missionId)} />
        </View>
        <View className="flex-1">
          <MenuButton compact active={typing} label="Invite by ID" text="Type ID" icon="keyboard-outline" onPress={() => setTyping((t) => !t)} />
        </View>
      </View>
      {typing ? (
        <View className="gap-2">
          <View className="flex-row gap-2">
            <View className="flex-1">
              <TextField
                accessibilityLabel="Public ID"
                placeholder="ABCD-2345"
                value={text}
                onChangeText={(t) => {
                  setText(t);
                  setError(null);
                }}
                onSubmitEditing={() => void send()}
                invalid={error !== null}
                mono
                autoCapitalize="characters"
                autoCorrect={false}
                autoComplete="off"
                returnKeyType="send"
              />
            </View>
            <MenuButton label="Send invite" text="Send" icon="send" onPress={() => void send()} disabled={sending} />
          </View>
          {error ? <Text className="text-sm text-danger">{error}</Text> : null}
        </View>
      ) : null}
    </MenuSection>
  );
}
