import { useIsFocused, useRouter } from 'expo-router';
import { useEffect, useRef, useState, type ReactNode } from 'react';
import { ActivityIndicator, Platform, Pressable, RefreshControl, ScrollView, Switch, Text, useWindowDimensions, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { Icon, type IconName } from '@/components/ui/Icon';
import { Backdrop, PAGE_LANDSCAPE_SIDE, PAGE_PORTRAIT_SIDE, PageTopBar, PageTopButton, PageTopDivider } from '@/components/ui/PageChrome';
import { Toast } from '@/components/ui/Toast';
import { nameAndRank } from '@/features/account/name-and-rank';
import { useOwnerStop } from '@/features/live/use-owner-stop';
import { isLandscape } from '@/features/map/layout';
import { teammateSidc } from '@/features/symbology/presets';
import { RoleSymbolImage } from '@/features/symbology/RoleSymbolImage';
import { localNote, localReason } from '@/features/sync/menus/ActivityMenu';
import { observeMissionShared } from '@/features/sync/repository';
import { TEAM_MENU } from '@/features/live/messages';
import { useRememberedObservable } from '@/hooks/use-observable';
import { useScrolled } from '@/hooks/use-scrolled';
import { useCommandContext } from '@/lib/db/command-context-provider';
import { useAccount } from '@/stores/account';
import { openAccount, usePhoneAccounts } from '@/stores/phone-accounts';
import { useToast } from '@/stores/toast';
import { useTheme } from '@/theme/ThemeProvider';

import { approveRequest, cancelInvite, declineRequest, setMembersCanInvite, type SharingResult } from './api';
import {
  DEPARTING,
  INVITE_CHOICE,
  MEMBERS_CAN_INVITE_HINT,
  NO_TEAMMATES,
  sharingMessage,
  STOP_LOCATIONS,
  TRY_AGAIN,
  UPDATING_INVITES,
  type SharingAction,
} from './messages';
import { takeInvitesChanged } from './invites-changed';
import { useMissionRunState } from './mission-run';
import { memberName, observeMissionAccess, type Member, type MissionAccess } from './roles';
import { observeTeamMission, useTeamLists, type TeamMission } from './team-data';
import { MemberMenu } from './ui/MemberMenu';
import { SharingSection } from './ui/SharingSection';
import { PersonRow, StatusCard, TeamCard, TeamSection, TeamTag } from './ui/team-parts';
import { YouCard } from './ui/YouCard';

/** Shows a failure (what happened and what to do, for `action`) as a toast; whether it went through. */
const showError = (action: SharingAction, result: SharingResult<unknown>): boolean => {
  if (!result.ok) useToast.getState().show(sharingMessage(result.error, action));
  return result.ok;
};

/** Readable line length on wide screens in portrait (tablets), as on About. */
const MAX_CONTENT_WIDTH = 720;

/**
 * Manage team: the full-screen hub for who is in the mission and how others join it, opened from the map menu's Manage team row (and the Team menu's Manage team button).
 * Any active member sees the members and can open the mission's QR code; the owner also resets the code, turns "Members
 * can add people" on or off, and removes members; approvers (the owner, or any member while the switch is on) see and answer
 * join requests, see pending invites and invite by scan or typed ID; a member can leave, keeping a copy or not.
 * Requests, invites and the code come from the server (on open, whenever the inbox stamp moves and, on Android, on pull-to-refresh); the members and the
 * switch come through sync. A file that doesn't sync says why instead; a mission not uploaded yet says it syncs first.
 * An owner or member also sets whether this device shares its location in the mission (Your location).
 * Landscape puts the people on the left and inviting and joining on the right.
 */
export function TeamScreen({ missionId }: { missionId: string }) {
  const ctx = useCommandContext();
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const user = useAccount((s) => s.user);
  const phoneAccount = usePhoneAccounts((s) => openAccount(s));
  const myPublicId = user?.public_id ?? null;
  const [openedAt] = useState(Date.now);
  // An owner's stop synced while the app was closed turns Your location off, with the notice, without waiting for the map.
  useOwnerStop(missionId);
  // Each starts from what it read last time Team was open (null the first time, until read): no flash of a wrong state.
  const access = useRememberedObservable<MissionAccess | null>(
    ctx.db,
    `team-access:${missionId}:${myPublicId ?? ''}`,
    () => observeMissionAccess(ctx.db, missionId, myPublicId),
    null,
    [ctx, missionId, myPublicId],
  );
  const mission = useRememberedObservable<TeamMission | null>(ctx.db, `team-mission:${missionId}`, () => observeTeamMission(ctx.db, missionId), null, [ctx, missionId]);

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

  // In a synced file, a mission with no member rows is the account's own: personal (only on this phone) until Start shares
  // it, or shared and waiting for sync to bring its team. Either way its host starts it here.
  const shared = useRememberedObservable<boolean | null>(ctx.db, `team-shared:${missionId}`, () => observeMissionShared(ctx.db, missionId, ctx.synced), null, [
    ctx,
    missionId,
  ]);
  let note: { text: string; icon: IconName } | null = null;
  if (!ctx.synced) note = { text: localNote(localReason({ user, openAccount: phoneAccount, now: openedAt }), 0), icon: 'cloud-off-outline' };
  else if (access?.role === 'departing') note = { text: DEPARTING, icon: 'account-remove-outline' };
  const title = name ? <MissionTitle name={name} /> : null;
  const ownSharing = ctx.synced && access?.role === 'local' && shared !== null ? <SharingSection missionId={missionId} host personal={!shared} name={name} title={title} /> : null;
  // A synced file's mission not read yet: a loading card where Sharing will be, rather than a guess.
  const loading = ctx.synced && note === null && (access === null || mission === null || (access.role === 'local' && shared === null));
  // Only an approver has anything here from the server (requests and invites) to pull again.
  const refresh = active && access?.canInvite ? { refreshing: lists.refreshing, onRefresh: () => void lists.refresh() } : null;
  const showCode = active ? () => router.push({ pathname: '/team/code/[missionId]', params: { missionId } }) : null;
  const frame = (content: ReactNode) => <TeamFrame refresh={refresh} onShowCode={showCode} content={content} />;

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
          title={title}
          frame={frame}
        />
      ) : (
        frame(
          note || loading ? (
            <>
              {title}
              {note ? <TeamNote text={note.text} icon={note.icon} /> : <TeamLoading />}
            </>
          ) : (
            ownSharing
          ),
        )
      )}
      {/* Its own toasts (an invite sent from the scanner, a removal that failed) show while it is the screen on top. */}
      {focused ? <Toast top={(isCard() && !landscape ? 0 : insets.top) + 8} landscape={landscape} /> : null}
    </View>
  );
}

/** Sharing's card with a spinner, while what the mission is (shared, and whose) is still being read: a moment on first open. */
function TeamLoading() {
  const { colors } = useTheme();
  return (
    <View testID="team-loading">
      <StatusCard>
        <ActivityIndicator color={colors['text-muted']} />
      </StatusCard>
    </View>
  );
}

/** Why there's no team to show, and what to do: in a card like Team's others (TeamCard), with an amber icon. */
function TeamNote({ text, icon }: { text: string; icon: IconName }) {
  const { colors } = useTheme();
  return (
    <View testID="team-note" className="flex-row items-center gap-3 rounded-2xl border border-border-subtle bg-surface p-4">
      <View testID="team-note-icon" className="h-10 w-10 items-center justify-center rounded-full bg-accent-selected">
        <Icon name={icon} size={22} color={colors.accent} />
      </View>
      <Text className="flex-1 text-base text-text">{text}</Text>
    </View>
  );
}

/** iOS shows the modal as a card below the status bar; Android shows it full screen, under the status bar. */
const isCard = () => Platform.OS === 'ios';

type FrameProps = {
  refresh: { refreshing: boolean; onRefresh: () => void } | null;
  /** The mission code button at the top bar's right; null when there's no code to show (not in the mission). */
  onShowCode: (() => void) | null;
  /** The mission's name and everything under it, top to bottom. */
  content: ReactNode;
};

/** The mission's name, over its status line. */
function MissionTitle({ name }: { name: string }) {
  return (
    <Text testID="team-mission-name" numberOfLines={2} className="font-mono-bold text-4xl leading-[44px] text-text">
      {name}
    </Text>
  );
}

/**
 * Team in the app's page chrome (see PageChrome), like Account: the topographic backdrop and one pinned bar, Close, TEAM
 * and the mission code button; under it, one scrolling column (in landscape too), at most a readable width.
 */
function TeamFrame({ refresh, onShowCode, content }: FrameProps) {
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const { colors } = useTheme();
  const { width, height } = useWindowDimensions();
  const landscape = isLandscape(width, height);
  const mainScroll = useScrolled();
  // Android only: in the iOS card, a pull-to-refresh control left untouched stops the whole screen taking taps a few
  // seconds after it opens (seen on iPhone). The timed refresh and the refresh after each action cover iOS.
  const refreshControl = refresh && !isCard() ? <RefreshControl refreshing={refresh.refreshing} onRefresh={refresh.onRefresh} tintColor={colors['text-muted']} /> : undefined;
  const codeButton = onShowCode ? <PageTopButton icon="qrcode" label="Show mission code" onPress={onShowCode} /> : undefined;
  const side = landscape ? PAGE_LANDSCAPE_SIDE : PAGE_PORTRAIT_SIDE;
  const sides = { paddingLeft: insets.left + side, paddingRight: insets.right + side };
  return (
    <View testID="team-page" className="flex-1 overflow-hidden bg-surface-sunken">
      <Backdrop width={width} height={height} />
      {/* A modal on iOS starts below the status bar (as the callsign sheet does), so no top inset there. */}
      <PageTopBar
        testID="team-top"
        title="TEAM"
        onBack={() => router.back()}
        close
        right={codeButton}
        style={{ paddingTop: (isCard() && !landscape ? 0 : insets.top) + 12, ...sides }}
      />
      <PageTopDivider testID="team-top-divider" scrolled={mainScroll.scrolled} />
      <ScrollView
        testID="team-scroll"
        keyboardShouldPersistTaps="handled"
        onScroll={mainScroll.onScroll}
        scrollEventThrottle={mainScroll.scrollEventThrottle}
        contentContainerStyle={{ ...sides, paddingTop: 16, paddingBottom: insets.bottom + 24 }}
        refreshControl={refreshControl}>
        <View className="w-full gap-6 self-center" style={{ maxWidth: MAX_CONTENT_WIDTH }}>
          {content}
        </View>
      </ScrollView>
    </View>
  );
}

/** What the screen couldn't load (requests and invites; the code says so in its popup), why, and Try again. */
function LoadError({ text, busy, onTryAgain }: { text: string; busy: boolean; onTryAgain: () => void }) {
  return (
    <StatusCard tone="danger" icon="alert-circle" text={text} testID="team-load-error">
      <WideButton label={TRY_AGAIN} text={TRY_AGAIN} icon="refresh" onPress={onTryAgain} disabled={busy} />
    </StatusCard>
  );
}

type PanelProps = {
  missionId: string;
  missionName: string;
  myPublicId: string;
  access: MissionAccess;
  membersCanInvite: boolean;
  lists: ReturnType<typeof useTeamLists>;
  title: ReactNode;
  /** Lays the screen out: everything, top to bottom. */
  frame: (content: ReactNode) => ReactNode;
};

/**
 * An owner's or member's Team, by how often each part is needed: the mission's name, status and sharing control; then
 * what needs doing (couldn't load, requests to join); then you; then the owner's Mission settings; then the teammates,
 * last, so a long list never buries anything.
 */
function TeamPanel({ missionId, missionName, myPublicId, access, membersCanInvite, lists, title, frame }: PanelProps) {
  const router = useRouter();
  const { colors } = useTheme();
  const owner = access.role === 'owner';
  const accountCallsign = useAccount((s) => s.user?.preferred_callsign) ?? '';
  const liveOn = useAccount((s) => s.user?.live_locations === true);
  const approver = access.canInvite;
  // Remove, Force remove and Leave ask first, in a sheet over Team, which then does it (Leave closes Team for Missions).
  const askConfirm = (kind: 'leave' | 'remove' | 'force_remove' | 'stop_locations', member?: Member) =>
    router.push({
      pathname: '/team/confirm/[missionId]',
      params: { missionId, kind, name: missionName, ...(member ? { member: member.publicId, who: memberName(member) } : {}) },
    });

  const answer = async (action: SharingAction, send: Promise<SharingResult<unknown>>) => {
    showError(action, await send);
    await lists.refresh();
  };

  const requests =
    approver && lists.requests.length > 0 ? (
      <TeamSection testID="team-requests" label="Requests" waiting={{ value: lists.requests.length, label: TEAM_MENU.requestsWaiting(lists.requests.length) }}>
        <TeamCard>
          {lists.requests.map((r) => {
            const who = r.callsign || r.public_id;
            return (
              <View key={r.id} className="gap-3 pb-3">
                <PersonRow name={who} detail={nameAndRank(r)} />
                <View className="flex-row gap-3 pl-16 pr-4">
                  <View className="flex-1">
                    <SmallButton label={`Decline ${who}`} text="Decline" onPress={() => void answer('declineRequest', declineRequest(missionId, r.id))} />
                  </View>
                  <View className="flex-1">
                    <SmallButton label={`Approve ${who}`} text="Approve" accent onPress={() => void answer('approve', approveRequest(missionId, r.id))} />
                  </View>
                </View>
              </View>
            );
          })}
        </TeamCard>
      </TeamSection>
    ) : null;

  const me = access.members.find((m) => m.publicId === myPublicId) ?? null;
  const owners = access.members.find((m) => m.isOwner) ?? null;
  const you = me ? (
    <YouCard
      missionId={missionId}
      me={me}
      accountCallsign={accountCallsign}
      liveOn={liveOn}
      onEdit={() => router.push({ pathname: '/team/identity/[missionId]', params: { missionId } })}
      onLeave={owner ? null : () => askConfirm('leave')}
    />
  ) : null;

  // Only the owner sets whether members can add people, and stops everyone's location sharing.
  const settings = owner ? (
    <TeamSection testID="team-settings" label="Mission settings">
      <TeamCard>
        <SwitchRow missionId={missionId} synced={membersCanInvite} />
        {liveOn ? <StopLocations missionId={missionId} onPress={() => askConfirm('stop_locations')} /> : null}
      </TeamCard>
    </TeamSection>
  ) : null;

  const others = access.members.filter((m) => m.publicId !== myPublicId);
  const showInvites = approver && (lists.invites.length > 0 || lists.updating);
  // Nobody to list: one row to invite from, in place of + Invite. Only once the invites are read, as there may be one.
  const empty = approver && others.length === 0 && !showInvites;
  const openInvite = () => router.push({ pathname: '/team/invite-choice/[missionId]', params: { missionId } });
  const teammates = (
    <TeamSection
      testID="team-members"
      label="Teammates"
      count={others.length}
      right={
        approver && !empty ? (
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={INVITE_CHOICE.title}
            onPress={openInvite}
            hitSlop={8}
            className="flex-row items-center gap-1 active:opacity-60">
            <Icon name="plus" size={16} color={colors.accent} />
            <Text className="text-sm font-bold text-accent">{INVITE_CHOICE.button}</Text>
          </Pressable>
        ) : null
      }>
      {others.length > 0 || showInvites ? (
        <TeamCard>
          {showInvites ? (
            <View testID="team-invites">
              <Text className="px-4 pt-3 font-mono-bold text-[11px] uppercase tracking-[3px] text-text-muted">{`Pending invites · ${lists.invites.length}`}</Text>
              {lists.invites.map((i) => {
                const who = i.invited_user.preferred_callsign || i.invited_user.public_id;
                return (
                  <PersonRow key={i.id} name={who} muted>
                    <SmallButton label={`Cancel invite to ${who}`} text="Cancel" onPress={() => void answer('cancelInvite', cancelInvite(missionId, i.id))} />
                  </PersonRow>
                );
              })}
              {lists.updating ? (
                <View testID="team-invites-updating" className="min-h-10 flex-row items-center gap-2 px-4 pb-3">
                  <ActivityIndicator color={colors['text-muted']} />
                  <Text className="text-sm text-text-muted">{UPDATING_INVITES}</Text>
                </View>
              ) : null}
            </View>
          ) : null}
          {others.map((m) => {
            const who = memberName(m);
            return (
              <PersonRow
                key={m.publicId}
                name={who}
                lead={<RoleSymbolImage sidc={teammateSidc(m.missionRole, m.missionLeader)} width={36} height={28} />}
                detail={nameAndRank({ first_name: m.firstName, last_name: m.lastName, rank: m.rank })}
                tags={m.isOwner ? <TeamTag text="OWNER" tone="accent" /> : null}>
                {owner ? (
                  <MemberMenu
                    who={who}
                    items={[
                      {
                        text: 'Remove',
                        label: `Remove ${who}`,
                        icon: 'account-remove-outline',
                        onPress: () => askConfirm('remove', m),
                      },
                      { text: 'Force remove', label: `Force remove ${who}`, icon: 'delete-outline', danger: true, onPress: () => askConfirm('force_remove', m) },
                    ]}
                  />
                ) : null}
              </PersonRow>
            );
          })}
        </TeamCard>
      ) : null}
      {empty ? lists.invitesLoaded ? <NoTeammates onInvite={openInvite} /> : <TeammatesLoading /> : null}
    </TeamSection>
  );

  const error = lists.error ? <LoadError text={lists.error} busy={lists.refreshing} onTryAgain={() => void lists.refresh()} /> : null;
  return frame(
    <>
      <SharingSection
        missionId={missionId}
        host={owner}
        personal={false}
        players={access.members.length}
        name={missionName}
        title={title}
        hostedBy={owner ? null : owners ? memberName(owners) : null}
      />
      {error}
      {requests}
      {you}
      {settings}
      {teammates}
    </>,
  );
}

/** Teammates with nobody in it yet: says so, and the whole row (not just its Invite) opens the invite sheet. */
function NoTeammates({ onInvite }: { onInvite: () => void }) {
  const { colors } = useTheme();
  return (
    <Pressable
      testID="team-empty"
      accessibilityRole="button"
      accessibilityLabel={INVITE_CHOICE.title}
      accessibilityHint={NO_TEAMMATES.title}
      onPress={onInvite}
      className="min-h-[70px] flex-row items-center gap-3 rounded-2xl border border-border-subtle bg-surface py-3 pl-3.5 pr-3 active:opacity-60">
      <View className="h-11 w-11 items-center justify-center rounded-xl bg-accent-wash">
        <Icon name="account-plus" size={22} color={colors.accent} />
      </View>
      <View className="flex-1">
        <Text className="text-base font-bold text-text">{NO_TEAMMATES.title}</Text>
        <Text className="text-sm text-text-muted">{NO_TEAMMATES.text}</Text>
      </View>
      <View className="h-10 flex-row items-center justify-center gap-1.5 rounded-lg bg-accent px-3.5">
        <Icon name="plus" size={16} color={colors['on-accent']} />
        <Text className="text-sm font-bold text-on-accent">{INVITE_CHOICE.button}</Text>
      </View>
    </Pressable>
  );
}

/** Where NoTeammates will be, at its height, until the pending invites are read: a moment on opening. */
function TeammatesLoading() {
  const { colors } = useTheme();
  return (
    <View testID="team-members-loading" className="min-h-[70px] items-center justify-center rounded-2xl border border-border-subtle bg-surface">
      <ActivityIndicator color={colors['text-muted']} />
    </View>
  );
}

/**
 * The owner's Stop everyone's location sharing (red outline), and Learn more under it: only while the mission is
 * sharing, and nothing until that is read. Not sharing, no location is sent or kept (stopping clears them all), so it
 * would only turn everyone's switch off for the next start while saying sharing stopped.
 */
function StopLocations({ missionId, onPress }: { missionId: string; onPress: () => void }) {
  const router = useRouter();
  const { colors } = useTheme();
  const state = useMissionRunState(missionId);
  if (state !== 'running') return null;
  return (
    <View className="gap-2 p-4">
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={STOP_LOCATIONS.button}
        onPress={onPress}
        className="h-12 flex-row items-center justify-center gap-3 rounded-xl border border-danger bg-surface-raised px-4 active:opacity-60">
        <Icon name="map-marker-off-outline" size={20} color={colors.danger} />
        <Text numberOfLines={1} className="shrink text-base font-bold text-danger">
          {STOP_LOCATIONS.button}
        </Text>
      </Pressable>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={STOP_LOCATIONS.help.link}
        onPress={() => router.push('/team/stop-help')}
        className="min-h-8 flex-row items-center gap-1.5 self-start active:opacity-60">
        <Icon name="information-outline" size={16} color={colors.accent} />
        <Text className="text-sm font-semibold text-accent">{STOP_LOCATIONS.help.link}</Text>
      </Pressable>
    </View>
  );
}

/** "Members can add people" (members_can_invite): the owner's switch. Held as set until sync brings it back. */
function SwitchRow({ missionId, synced }: { missionId: string; synced: boolean }) {
  const { colors } = useTheme();
  // What the owner set, shown until sync brings any change to the switch (theirs, or a newer one from another phone).
  const [pending, setPending] = useState<{ value: boolean; from: boolean } | null>(null);
  const shown = pending && pending.from === synced ? pending.value : synced;
  const change = async (on: boolean) => {
    setPending({ value: on, from: synced });
    if (!showError('setSwitch', await setMembersCanInvite(missionId, on))) setPending(null);
  };
  return (
    <View className="min-h-[72px] flex-row items-center gap-4 px-4 py-3">
      <View className="flex-1 gap-0.5">
        <Text className="text-base font-semibold text-text">Members can add people</Text>
        <Text className="text-sm text-text-muted">{MEMBERS_CAN_INVITE_HINT}</Text>
      </View>
      <Switch
        accessibilityLabel="Members can add people"
        value={shown}
        onValueChange={(on) => void change(on)}
        trackColor={{ false: colors.border, true: colors.accent }}
        thumbColor={colors.text}
        ios_backgroundColor={colors.border}
      />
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
      className={`h-12 flex-row items-center justify-center gap-3 rounded-xl border px-4 active:opacity-60 ${active ? 'border-accent bg-accent-selected' : 'border-border bg-surface-raised'} ${disabled ? 'opacity-50' : ''}`}>
      <Icon name={icon} size={22} color={active ? colors.accent : colors.text} />
      <Text numberOfLines={1} className="shrink text-lg font-bold text-text">
        {text}
      </Text>
    </Pressable>
  );
}
