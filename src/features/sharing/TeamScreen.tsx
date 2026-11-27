import { useIsFocused, useRouter } from 'expo-router';
import { useEffect, useRef, useState, type ReactNode } from 'react';
import { ActivityIndicator, Pressable, RefreshControl, ScrollView, Switch, Text, useWindowDimensions, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { ConfirmDialog } from '@/components/ui/ConfirmDialog';
import { Icon, type IconName } from '@/components/ui/Icon';
import { Backdrop, PAGE_LANDSCAPE_SIDE, PAGE_LEFT_SHARE, PAGE_PORTRAIT_SIDE, PageBackButton, PageEyebrow, PageTopBar, PageTopDivider } from '@/components/ui/PageChrome';
import { Toast } from '@/components/ui/Toast';
import { isLandscape } from '@/features/map/layout';
import { localNote, localReason } from '@/features/sync/menus/ActivityMenu';
import { useObservable } from '@/hooks/use-observable';
import { useScrolled } from '@/hooks/use-scrolled';
import { useCommandContext } from '@/lib/db/command-context-provider';
import { useAccount } from '@/stores/account';
import { openAccount, usePhoneAccounts } from '@/stores/phone-accounts';
import { useToast } from '@/stores/toast';
import { useTheme } from '@/theme/ThemeProvider';

import { approveRequest, cancelInvite, declineRequest, removeMember, setMembersCanInvite, type SharingResult } from './api';
import { leave } from './departures';
import {
  DEPARTING,
  forceRemoveConfirm,
  KEEP_A_COPY,
  LEAVE_MESSAGE,
  leaveMessages,
  LEAVE_WITHOUT_COPY,
  leaveTitle,
  MEMBERS_CAN_INVITE_HINT,
  MISSION_CODE_ROW,
  NOT_UPLOADED,
  sharingMessage,
  TRY_AGAIN,
  UPDATING_INVITES,
  type SharingAction,
} from './messages';
import { takeInvitesChanged } from './invites-changed';
import { openScanner } from './open-scanner';
import { observeMissionAccess, type Member, type MissionAccess } from './roles';
import { observeTeamMission, useTeamLists, type TeamMission } from './team-data';
import { MemberMenu } from './ui/MemberMenu';
import { PersonRow, TeamCard, TeamSection, TeamTag } from './ui/team-parts';

/** Shows a failure (what happened and what to do, for `action`) as a toast; whether it went through. */
const showError = (action: SharingAction, result: SharingResult<unknown>): boolean => {
  if (!result.ok) useToast.getState().show(sharingMessage(result.error, action));
  return result.ok;
};

/** Readable line length on wide screens in portrait (tablets), as on About. */
const MAX_CONTENT_WIDTH = 720;

/**
 * Manage team: the full-screen hub for who is in the mission and how others join it, opened from the menu's Team row.
 * Any active member sees the members and can open the mission's QR code; the owner also resets the code, turns "Members
 * can invite" on or off, and removes members; approvers (the owner, or any member while the switch is on) see and answer
 * join requests, see pending invites and invite by scan or typed ID; a member can leave, keeping a copy or not.
 * Requests, invites and the code come from the server (on open, every 15 s and on pull-to-refresh); the members and the
 * switch come through sync. A file that doesn't sync says why instead; a mission not uploaded yet says it syncs first.
 * Landscape puts the people on the left and inviting and joining on the right.
 */
export function TeamScreen({ missionId }: { missionId: string }) {
  const ctx = useCommandContext();
  const insets = useSafeAreaInsets();
  const user = useAccount((s) => s.user);
  const phoneAccount = usePhoneAccounts((s) => openAccount(s));
  const myPublicId = user?.public_id ?? null;
  const [openedAt] = useState(Date.now);
  const access = useObservable<MissionAccess | null>(() => observeMissionAccess(ctx.db, missionId, myPublicId), null, [ctx, missionId, myPublicId]);
  const mission = useObservable<TeamMission | null>(() => observeTeamMission(ctx.db, missionId), null, [ctx, missionId]);

  const active = ctx.synced && (access?.role === 'owner' || access?.role === 'member');
  const lists = useTeamLists(missionId, active && !!access?.canInvite);
  const name = mission?.name ?? '';
  const focused = useIsFocused();
  const { width, height } = useWindowDimensions();
  const landscape = isLandscape(width, height);

  // Back on top after an invite was sent (from the scanner or Invite by ID): ask again at once rather than at the next
  // timed refresh. Only the change from covered to on top counts (opening already asks), and only after a send: closing
  // those screens without sending leaves the invites alone.
  const { reload } = lists;
  const wasFocused = useRef(focused);
  useEffect(() => {
    if (focused && !wasFocused.current && active && takeInvitesChanged(missionId)) void reload();
    wasFocused.current = focused;
  }, [focused, active, reload, missionId]);

  let note: string | null = null;
  if (!ctx.synced) note = localNote(localReason({ user, openAccount: phoneAccount, now: openedAt }), 0);
  else if (access?.role === 'local') note = NOT_UPLOADED;
  else if (access?.role === 'departing') note = DEPARTING;
  // Only an approver has anything here from the server (requests and invites) to pull again.
  const refresh = active && access?.canInvite ? { refreshing: lists.refreshing, onRefresh: () => void lists.refresh() } : null;
  const frame = (people: ReactNode, controls: ReactNode) => <TeamFrame name={name} landscape={landscape} refresh={refresh} people={people} controls={controls} />;

  return (
    <View className="flex-1">
      {ctx.synced && access && mission && (access.role === 'owner' || access.role === 'member') ? (
        <TeamPanel
          missionId={missionId}
          missionName={name}
          myPublicId={myPublicId ?? ''}
          access={access}
          membersCanInvite={mission.membersCanInvite}
          lists={lists}
          frame={frame}
        />
      ) : (
        frame(note ? <Text className="text-base text-text-muted">{note}</Text> : null, null)
      )}
      {/* Its own toasts (an invite sent from the scanner, a removal that failed) show while it is the screen on top. */}
      {focused ? <Toast top={insets.top + 8} landscape={landscape} /> : null}
    </View>
  );
}

type FrameProps = {
  name: string;
  landscape: boolean;
  refresh: { refreshing: boolean; onRefresh: () => void } | null;
  people: ReactNode;
  controls: ReactNode;
};

/**
 * Team in the app's page chrome (see PageChrome), like Account: the topographic backdrop, Back, the amber ◆ TEAM over
 * the mission's name, pinned while the rest scrolls under it. Portrait: RTAP across the top, then the people and the
 * controls in one column. Landscape: the left column (backdrop, Back and the title pinned) holds the controls; the right
 * holds the people.
 */
function TeamFrame({ name, landscape, refresh, people, controls }: FrameProps) {
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const { colors } = useTheme();
  const { width, height } = useWindowDimensions();
  const mainScroll = useScrolled();
  const sideScroll = useScrolled();
  const refreshControl = refresh ? <RefreshControl refreshing={refresh.refreshing} onRefresh={refresh.onRefresh} tintColor={colors['text-muted']} /> : undefined;
  const title = (
    <View testID="team-header" className="gap-2">
      <PageEyebrow text="Team" />
      {/* Shown once the mission has loaded (empty until then, it would only hold the line). */}
      {name ? (
        <Text
          testID="team-mission-name"
          accessibilityRole="header"
          numberOfLines={2}
          className={`font-mono-bold text-text ${landscape ? 'text-[32px] leading-[40px]' : 'text-4xl leading-[44px]'}`}>
          {name}
        </Text>
      ) : null}
    </View>
  );

  if (landscape) {
    const leftWidth = Math.round(width * PAGE_LEFT_SHARE);
    const leftSide = Math.max(PAGE_LANDSCAPE_SIDE, insets.left + 24);
    return (
      <View testID="team-landscape" className="flex-1 flex-row bg-surface-sunken">
        <View className="overflow-hidden border-r border-border-subtle" style={{ width: leftWidth }}>
          <Backdrop width={leftWidth} height={height} />
          <View testID="team-top" className="gap-4 pb-4" style={{ paddingTop: insets.top + 20, paddingLeft: leftSide, paddingRight: 24 }}>
            <PageBackButton onPress={() => router.back()} />
            {title}
          </View>
          <PageTopDivider testID="team-top-divider" scrolled={sideScroll.scrolled} />
          <ScrollView
            testID="team-side-scroll"
            keyboardShouldPersistTaps="handled"
            onScroll={sideScroll.onScroll}
            scrollEventThrottle={sideScroll.scrollEventThrottle}
            contentContainerStyle={{ paddingTop: 16, paddingBottom: insets.bottom + 24, paddingLeft: leftSide, paddingRight: 24 }}
            showsVerticalScrollIndicator={false}>
            {controls}
          </ScrollView>
        </View>
        <ScrollView
          testID="team-scroll"
          keyboardShouldPersistTaps="handled"
          contentContainerStyle={{
            paddingTop: insets.top + 24,
            paddingBottom: insets.bottom + 24,
            paddingLeft: 24,
            paddingRight: Math.max(24, insets.right + 16),
          }}
          refreshControl={refreshControl}>
          {people}
        </ScrollView>
      </View>
    );
  }

  const sides = { paddingLeft: insets.left + PAGE_PORTRAIT_SIDE, paddingRight: insets.right + PAGE_PORTRAIT_SIDE };
  return (
    <View testID="team-portrait" className="flex-1 overflow-hidden bg-surface-sunken">
      <Backdrop width={width} height={height} />
      <PageTopBar testID="team-top" onBack={() => router.back()} />
      <View className="pb-4 pt-4" style={sides}>
        {title}
      </View>
      <PageTopDivider testID="team-top-divider" scrolled={mainScroll.scrolled} />
      <ScrollView
        testID="team-scroll"
        keyboardShouldPersistTaps="handled"
        onScroll={mainScroll.onScroll}
        scrollEventThrottle={mainScroll.scrollEventThrottle}
        contentContainerStyle={{ ...sides, paddingTop: 16, paddingBottom: insets.bottom + 24 }}
        refreshControl={refreshControl}>
        <View className="w-full gap-6 self-center" style={{ maxWidth: MAX_CONTENT_WIDTH }}>
          {people}
          {controls}
        </View>
      </ScrollView>
    </View>
  );
}

/** What the screen couldn't load (requests and invites; the code says so in its popup), why, and Try again. */
function LoadError({ text, busy, onTryAgain }: { text: string; busy: boolean; onTryAgain: () => void }) {
  return (
    <View className="items-start gap-3">
      <Text className="text-base text-danger">{text}</Text>
      <WideButton label={TRY_AGAIN} text={TRY_AGAIN} icon="refresh" onPress={onTryAgain} disabled={busy} />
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
  /** Lays the screen out: who is in it (and asking to join), and everything else (inviting, joining, leaving). */
  frame: (people: ReactNode, controls: ReactNode) => ReactNode;
};

type Confirm = { kind: 'force'; member: Member } | { kind: 'leave' };

function TeamPanel({ missionId, missionName, myPublicId, access, membersCanInvite, lists, frame }: PanelProps) {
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
    if (confirm.kind === 'leave') return runLeave(true);
    const r = await removeMember(missionId, confirm.member.publicId, true);
    // Already gone: nothing left to confirm, so the dialog closes and a toast says so.
    if (!r.ok && r.error.code !== 'not_found') return setConfirmError(sharingMessage(r.error, 'remove'));
    if (!r.ok) showError('remove', r);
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

  const requests =
    approver && lists.requests.length > 0 ? (
      <TeamSection testID="team-requests" label="Requests" count={lists.requests.length}>
        <TeamCard>
          {lists.requests.map((r) => {
            const who = r.callsign || r.public_id;
            return (
              <PersonRow key={r.id} name={who}>
                <SmallButton label={`Decline ${who}`} text="Decline" onPress={() => void answer('declineRequest', declineRequest(missionId, r.id))} />
                <SmallButton label={`Approve ${who}`} text="Approve" accent onPress={() => void answer('approve', approveRequest(missionId, r.id))} />
              </PersonRow>
            );
          })}
        </TeamCard>
      </TeamSection>
    ) : null;
  const members = (
    <TeamSection testID="team-members" label="Members" count={access.members.length}>
      <TeamCard>
        {access.members.map((m) => {
          const who = memberName(m);
          return (
            <PersonRow
              key={m.publicId}
              name={who}
              tags={
                <>
                  {m.isOwner ? <TeamTag text="OWNER" tone="accent" /> : null}
                  {m.publicId === myPublicId ? <TeamTag text="YOU" tone="muted" /> : null}
                </>
              }>
              {owner && !m.isOwner ? (
                <MemberMenu
                  who={who}
                  onRemove={() => void removeMember(missionId, m.publicId, false).then((r) => showError('remove', r))}
                  onForceRemove={() => askConfirm({ kind: 'force', member: m })}
                />
              ) : null}
            </PersonRow>
          );
        })}
      </TeamCard>
    </TeamSection>
  );
  const invites =
    approver && (lists.invites.length > 0 || lists.updating) ? (
      <TeamSection testID="team-invites" label="Pending invites" count={lists.invites.length}>
        {lists.updating ? (
          <View testID="team-invites-updating" className="min-h-10 flex-row items-center gap-2">
            <ActivityIndicator color={colors['text-muted']} />
            <Text className="text-sm text-text-muted">{UPDATING_INVITES}</Text>
          </View>
        ) : null}
        {lists.invites.length > 0 ? (
          <TeamCard>
            {lists.invites.map((i) => {
              const who = i.invited_user.preferred_callsign || i.invited_user.public_id;
              return (
                <PersonRow key={i.id} name={who}>
                  <SmallButton label={`Cancel invite to ${who}`} text="Cancel" onPress={() => void answer('cancelInvite', cancelInvite(missionId, i.id))} />
                </PersonRow>
              );
            })}
          </TeamCard>
        ) : null}
      </TeamSection>
    ) : null;
  const invite = approver ? <InviteSection missionId={missionId} /> : null;
  const joining = (
    <TeamSection label="Joining">
      <TeamCard>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Show mission code"
          onPress={() => router.push({ pathname: '/team/code/[missionId]', params: { missionId } })}
          className="min-h-[72px] flex-row items-center gap-4 px-3 py-3 active:opacity-60">
          <View className="h-11 w-11 items-center justify-center rounded-[10px] bg-surface-raised">
            <Icon name="qrcode" size={24} color={colors.text} />
          </View>
          <View className="flex-1">
            <Text className="text-lg font-bold text-text">Mission code</Text>
            <Text className="text-base text-text-muted">{MISSION_CODE_ROW}</Text>
          </View>
          <Icon name="chevron-right" size={24} color={colors['text-muted']} />
        </Pressable>
        <SwitchRow missionId={missionId} owner={owner} synced={membersCanInvite} />
      </TeamCard>
    </TeamSection>
  );
  const error = lists.error ? <LoadError text={lists.error} busy={lists.refreshing} onTryAgain={() => void lists.refresh()} /> : null;
  const leaveButton =
    access.role === 'member' ? (
      <TeamSection label="Leave">
        <WideButton label="Leave mission" text="Leave mission" icon="logout" onPress={() => askConfirm({ kind: 'leave' })} />
      </TeamSection>
    ) : null;

  const dialog = (
      <ConfirmDialog
        visible={confirm !== null}
        title={confirm ? (confirm.kind === 'leave' ? leaveTitle(missionName) : 'Force remove') : ''}
        message={confirm ? (confirm.kind === 'leave' ? LEAVE_MESSAGE : forceRemoveConfirm(memberName(confirm.member), missionName)) : ''}
        confirmLabel={confirm?.kind === 'leave' ? KEEP_A_COPY : 'Force remove'}
        tone={confirm?.kind === 'leave' ? 'accent' : 'danger'}
        secondaryLabel={confirm?.kind === 'leave' ? LEAVE_WITHOUT_COPY : undefined}
        onSecondary={confirm?.kind === 'leave' ? () => void runLeave(false) : undefined}
        error={confirmError}
        onConfirm={() => void runConfirm()}
        onCancel={() => setConfirm(null)}
      />
  );
  return frame(
    <View className="gap-6">
      {requests}
      {members}
    </View>,
    <View className="gap-6">
      {error}
      {invite}
      {invites}
      {joining}
      {leaveButton}
      {dialog}
    </View>,
  );
}

/** A member's name: their callsign, or their public ID when they have none. */
const memberName = (member: Member) => member.callsign || member.publicId;

/** "Members can invite": the owner's switch; everyone else sees what it's set to. Held as set until sync brings it back. */
function SwitchRow({ missionId, owner, synced }: { missionId: string; owner: boolean; synced: boolean }) {
  const { colors } = useTheme();
  // What the owner set, shown until sync brings any change to the switch (theirs, or a newer one from another phone).
  const [pending, setPending] = useState<{ value: boolean; from: boolean } | null>(null);
  const shown = pending && pending.from === synced ? pending.value : synced;
  const change = async (on: boolean) => {
    setPending({ value: on, from: synced });
    if (!showError('setSwitch', await setMembersCanInvite(missionId, on))) setPending(null);
  };
  return (
    <View className="min-h-[72px] flex-row items-center gap-4 px-3 py-3">
      <View className="flex-1" accessible={!owner} accessibilityLabel={owner ? undefined : `Members can invite: ${synced ? 'on' : 'off'}`}>
        <Text className="text-lg font-bold text-text">Members can invite</Text>
        <Text className="text-base text-text-muted">{MEMBERS_CAN_INVITE_HINT[owner ? 'owner' : synced ? 'on' : 'off']}</Text>
      </View>
      {owner ? (
        <Switch
          accessibilityLabel="Members can invite"
          value={shown}
          onValueChange={(on) => void change(on)}
          trackColor={{ false: colors.border, true: colors.accent }}
          thumbColor={colors.text}
          ios_backgroundColor={colors.border}
        />
      ) : (
        <TeamTag text={synced ? 'ON' : 'OFF'} tone={synced ? 'accent' : 'muted'} />
      )}
    </View>
  );
}

/** A compact button on a person's row (Approve, Decline, Cancel). */
function SmallButton({ label, text, accent = false, onPress }: { label: string; text: string; accent?: boolean; onPress: () => void }) {
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      onPress={onPress}
      className={`h-10 items-center justify-center rounded-xl px-3 active:opacity-60 ${accent ? 'bg-accent' : 'border border-border bg-surface-raised'}`}>
      <Text className={`text-base font-bold ${accent ? 'text-on-accent' : 'text-text'}`}>{text}</Text>
    </Pressable>
  );
}

/** A full-size bordered button with an icon (Scan their code, Enter ID, Leave mission, Try again). */
function WideButton({ label, text, icon, onPress, active = false, disabled = false }: { label: string; text: string; icon: IconName; onPress: () => void; active?: boolean; disabled?: boolean }) {
  const { colors } = useTheme();
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityState={{ disabled, expanded: active || undefined }}
      disabled={disabled}
      onPress={onPress}
      className={`h-12 flex-row items-center justify-center gap-3 rounded-xl border px-4 active:opacity-60 ${active ? 'border-accent bg-accent-wash' : 'border-border bg-surface-raised'} ${disabled ? 'opacity-50' : ''}`}>
      <Icon name={icon} size={22} color={active ? colors.accent : colors.text} />
      <Text numberOfLines={1} className="shrink text-lg font-bold text-text">
        {text}
      </Text>
    </Pressable>
  );
}

/** Invite someone: scan a teammate's code, or type their public ID in the Invite by ID sheet. */
function InviteSection({ missionId }: { missionId: string }) {
  const router = useRouter();
  return (
    <TeamSection label="Invite someone">
      <View className="flex-row gap-3">
        <View className="flex-1">
          <WideButton label="Invite by scanning a code" text="Scan their code" icon="qrcode-scan" onPress={() => openScanner('person', missionId)} />
        </View>
        <View className="flex-1">
          <WideButton
            label="Invite by ID"
            text="Enter ID"
            icon="keyboard-outline"
            onPress={() => router.push({ pathname: '/team/invite/[missionId]', params: { missionId } })}
          />
        </View>
      </View>
    </TeamSection>
  );
}
