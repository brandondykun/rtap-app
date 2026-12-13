import { useIsFocused, useRouter } from 'expo-router';
import { useEffect, useRef, useState, type ReactNode } from 'react';
import { ActivityIndicator, Linking, Platform, Pressable, RefreshControl, ScrollView, Switch, Text, useWindowDimensions, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { Icon, type IconName } from '@/components/ui/Icon';
import { Backdrop, PAGE_LANDSCAPE_SIDE, PAGE_LEFT_SHARE, PAGE_PORTRAIT_SIDE, PageTopBar, PageTopButton, PageTopDivider } from '@/components/ui/PageChrome';
import { Toast } from '@/components/ui/Toast';
import { nameAndRank } from '@/features/account/name-and-rank';
import { useBackgroundPermission, type BackgroundPermission } from '@/features/live/background/permission';
import { OPEN_SETTINGS, YOUR_LOCATION, YOUR_LOCATION_STATUS } from '@/features/live/messages';
import { setSharing } from '@/features/live/sharing-switch';
import { useOwnerStop } from '@/features/live/use-owner-stop';
import { isLandscape } from '@/features/map/layout';
import { localNote, localReason } from '@/features/sync/menus/ActivityMenu';
import { observeMissionShared } from '@/features/sync/repository';
import { useRememberedObservable } from '@/hooks/use-observable';
import { useScrolled } from '@/hooks/use-scrolled';
import { useCommandContext } from '@/lib/db/command-context-provider';
import { useAccount } from '@/stores/account';
import { sharingOnIn, useLocationSharing } from '@/stores/location-sharing';
import { openAccount, usePhoneAccounts } from '@/stores/phone-accounts';
import { useToast } from '@/stores/toast';
import { useTheme } from '@/theme/ThemeProvider';

import { approveRequest, cancelInvite, declineRequest, removeMember, setMembersCanInvite, type SharingResult } from './api';
import {
  DEPARTING,
  MEMBERS_CAN_INVITE_HINT,
  sharingMessage,
  STOP_LOCATIONS,
  TRY_AGAIN,
  UPDATING_INVITES,
  type SharingAction,
} from './messages';
import { takeInvitesChanged } from './invites-changed';
import { useMissionRun, useMissionRunState } from './mission-run';
import { openScanner } from './open-scanner';
import { memberName, observeMissionAccess, type Member, type MissionAccess } from './roles';
import { observeTeamMission, useTeamLists, type TeamMission } from './team-data';
import { MemberMenu } from './ui/MemberMenu';
import { SharingSection } from './ui/SharingSection';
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
 * can add people" on or off, and removes members; approvers (the owner, or any member while the switch is on) see and answer
 * join requests, see pending invites and invite by scan or typed ID; a member can leave, keeping a copy or not.
 * Requests, invites and the code come from the server (on open, every 15 s and, on Android, on pull-to-refresh); the members and the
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
  const ownSharing = ctx.synced && access?.role === 'local' && shared !== null ? <SharingSection missionId={missionId} host personal={!shared} name={name} /> : null;
  // A synced file's mission not read yet: a loading card where Sharing will be, rather than a guess.
  const loading = ctx.synced && note === null && (access === null || mission === null || (access.role === 'local' && shared === null));
  // Only an approver has anything here from the server (requests and invites) to pull again.
  const refresh = active && access?.canInvite ? { refreshing: lists.refreshing, onRefresh: () => void lists.refresh() } : null;
  const showCode = active ? () => router.push({ pathname: '/team/code/[missionId]', params: { missionId } }) : null;
  const frame = (top: ReactNode, members: ReactNode) => (
    <TeamFrame name={name} landscape={landscape} refresh={refresh} onShowCode={showCode} top={top} members={members} />
  );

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
        frame(note ? <TeamNote text={note.text} icon={note.icon} /> : loading ? <TeamLoading /> : ownSharing, null)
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
    <TeamSection testID="team-loading" label="Sharing">
      <TeamCard>
        <View className="min-h-10 flex-row items-center px-3 py-3">
          <ActivityIndicator color={colors['text-muted']} />
        </View>
      </TeamCard>
    </TeamSection>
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
  name: string;
  landscape: boolean;
  refresh: { refreshing: boolean; onRefresh: () => void } | null;
  /** The mission code button at the top bar's right; null when there's no code to show (not in the mission). */
  onShowCode: (() => void) | null;
  /** Under the mission's name: sharing, inviting, the owner's switch and pending invites. */
  top: ReactNode;
  /** The members, last and alone: a long list pushes nothing out of reach. */
  members: ReactNode;
};

/**
 * Team in the app's page chrome (see PageChrome), like Account: the topographic backdrop and one pinned bar, Back, TEAM
 * and the mission code button. Portrait: under the bar, the mission's name, then `top`, then the members, all scrolling.
 * Landscape: the left column (backdrop, the bar pinned) scrolls the name and `top`; the right, the members.
 */
function TeamFrame({ name, landscape, refresh, onShowCode, top, members }: FrameProps) {
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const { colors } = useTheme();
  const { width, height } = useWindowDimensions();
  const mainScroll = useScrolled();
  const sideScroll = useScrolled();
  // Android only: in the iOS card, a pull-to-refresh control left untouched stops the whole screen taking taps a few
  // seconds after it opens (seen on iPhone). The timed refresh and the refresh after each action cover iOS.
  const refreshControl = refresh && !isCard() ? <RefreshControl refreshing={refresh.refreshing} onRefresh={refresh.onRefresh} tintColor={colors['text-muted']} /> : undefined;
  const codeButton = onShowCode ? <PageTopButton icon="qrcode" label="Show mission code" onPress={onShowCode} /> : undefined;
  // Shown once the mission has loaded (empty until then, it would only hold the line).
  const title = name ? (
    <Text testID="team-mission-name" numberOfLines={2} className={`font-mono-bold text-text ${landscape ? 'text-[32px] leading-[40px]' : 'text-4xl leading-[44px]'}`}>
      {name}
    </Text>
  ) : null;

  if (landscape) {
    const leftWidth = Math.round(width * PAGE_LEFT_SHARE);
    const leftSide = Math.max(PAGE_LANDSCAPE_SIDE, insets.left + 24);
    return (
      <View testID="team-landscape" className="flex-1 flex-row bg-surface-sunken">
        <View className="overflow-hidden border-r border-border-subtle" style={{ width: leftWidth }}>
          <Backdrop width={leftWidth} height={height} />
          <PageTopBar
            testID="team-top"
            title="TEAM"
            onBack={() => router.back()}
            close
            right={codeButton}
            style={{ paddingTop: insets.top + 20, paddingLeft: leftSide, paddingRight: 24, paddingBottom: 8 }}
          />
          <PageTopDivider testID="team-top-divider" scrolled={sideScroll.scrolled} />
          <ScrollView
            testID="team-side-scroll"
            keyboardShouldPersistTaps="handled"
            onScroll={sideScroll.onScroll}
            scrollEventThrottle={sideScroll.scrollEventThrottle}
            contentContainerStyle={{ paddingTop: 16, paddingBottom: insets.bottom + 24, paddingLeft: leftSide, paddingRight: 24 }}
            showsVerticalScrollIndicator={false}>
            <View className="gap-6">
              {title}
              {top}
            </View>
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
          {members}
        </ScrollView>
      </View>
    );
  }

  const sides = { paddingLeft: insets.left + PAGE_PORTRAIT_SIDE, paddingRight: insets.right + PAGE_PORTRAIT_SIDE };
  return (
    <View testID="team-portrait" className="flex-1 overflow-hidden bg-surface-sunken">
      <Backdrop width={width} height={height} />
      {/* A modal on iOS starts below the status bar (as the callsign sheet does), so no top inset there. */}
      <PageTopBar
        testID="team-top"
        title="TEAM"
        onBack={() => router.back()}
        close
        right={codeButton}
        style={{ paddingTop: (isCard() ? 0 : insets.top) + 12, ...sides }}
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
          {title}
          {top}
          {members}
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


function TeamPanel({ missionId, missionName, myPublicId, access, membersCanInvite, lists, frame }: PanelProps) {
  const router = useRouter();
  const { colors } = useTheme();
  const owner = access.role === 'owner';
  const accountCallsign = useAccount((s) => s.user?.preferred_callsign) ?? '';
  const approver = access.canInvite;
  // Force remove and Leave ask first, in a sheet over Team, which then does it (Leave closes Team for Missions).
  const askConfirm = (kind: 'leave' | 'remove' | 'stop_locations', member?: Member) =>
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
      <TeamSection testID="team-requests" label="Requests" count={lists.requests.length}>
        <TeamCard>
          {lists.requests.map((r) => {
            const who = r.callsign || r.public_id;
            return (
              <PersonRow key={r.id} name={who} detail={nameAndRank(r)}>
                <SmallButton label={`Decline ${who}`} text="Decline" onPress={() => void answer('declineRequest', declineRequest(missionId, r.id))} />
                <SmallButton label={`Approve ${who}`} text="Approve" accent onPress={() => void answer('approve', approveRequest(missionId, r.id))} />
              </PersonRow>
            );
          })}
        </TeamCard>
      </TeamSection>
    ) : null;
  const me = access.members.find((m) => m.publicId === myPublicId) ?? null;
  // Your callsign and rank here, in the open above the list (not in a menu), with Edit.
  const you = me ? (
    <TeamSection testID="team-you" label="Mission callsign, rank and role">
      <TeamCard>
        <View className="min-h-[60px] flex-row items-center gap-3 px-3 py-3">
          <View className="flex-1 gap-0.5">
            <Text numberOfLines={1} className="font-mono-bold text-base uppercase tracking-[2px] text-text">
              {me.rank ? `${me.callsign} · ${me.rank}` : me.callsign}
            </Text>
            <Text className="text-sm text-text-muted">{youNote(me, accountCallsign)}</Text>
          </View>
          <SmallButton
            label="Edit your callsign, rank and role in this mission"
            text="Edit"
            onPress={() => router.push({ pathname: '/team/identity/[missionId]', params: { missionId } })}
          />
        </View>
      </TeamCard>
    </TeamSection>
  ) : null;
  const list = (
    <TeamSection testID="team-members" label="Members" count={access.members.length}>
      <TeamCard>
        {access.members.map((m) => {
          const who = memberName(m);
          return (
            <PersonRow
              key={m.publicId}
              name={who}
              detail={nameAndRank({ first_name: m.firstName, last_name: m.lastName, rank: m.rank })}
              tags={
                <>
                  {m.isOwner ? <TeamTag text="OWNER" tone="accent" /> : null}
                  {m.publicId === myPublicId ? <TeamTag text="YOU" tone="muted" /> : null}
                </>
              }>
              {owner && !m.isOwner ? (
                <MemberMenu
                  who={who}
                  items={[
                    {
                      text: 'Remove',
                      label: `Remove ${who}`,
                      icon: 'account-remove-outline',
                      onPress: () => void removeMember(missionId, m.publicId, false).then((r) => showError('remove', r)),
                    },
                    { text: 'Force remove', label: `Force remove ${who}`, icon: 'delete-outline', danger: true, onPress: () => askConfirm('remove', m) },
                  ]}
                />
              ) : null}
              {/* A member's own row: Leave (the owner can't leave; they delete the mission from Missions). */}
              {!owner && m.publicId === myPublicId ? (
                <MemberMenu who={who} items={[{ text: 'Leave mission', label: 'Leave mission', icon: 'logout', danger: true, onPress: () => askConfirm('leave') }]} />
              ) : null}
            </PersonRow>
          );
        })}
      </TeamCard>
    </TeamSection>
  );
  // Your callsign and rank, then requests to join (waiting for an answer), then the members.
  const members = (
    <View className="gap-6">
      {you}
      {requests}
      {list}
    </View>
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
  const liveOn = useAccount((s) => s.user?.live_locations === true);
  // Only the owner sets whether members can add people; everyone else just sees what it allows (Invite someone or not).
  const membersCanInviteCard = owner ? (
    <TeamCard>
      <SwitchRow missionId={missionId} synced={membersCanInvite} />
    </TeamCard>
  ) : null;
  // The owner's: turns every member's location sharing off (asks first). Only while live locations are on for the account.
  const stopLocations =
    owner && liveOn ? <StopLocationsButton missionId={missionId} onPress={() => askConfirm('stop_locations')} /> : null;
  const error = lists.error ? <LoadError text={lists.error} busy={lists.refreshing} onTryAgain={() => void lists.refresh()} /> : null;
  // Members go last, alone: a long list never pushes anything below it out of reach.
  return frame(
    <View className="gap-6">
      <SharingSection missionId={missionId} host={owner} personal={false} players={access.members.length} name={missionName} />
      {liveOn ? <YourLocationCard missionId={missionId} /> : null}
      {error}
      {invite}
      {membersCanInviteCard}
      {invites}
      {stopLocations}
    </View>,
    members,
  );
}

/** The owner's Stop everyone's location sharing: only once the mission has been started, and nothing until that is read. */
function StopLocationsButton({ missionId, onPress }: { missionId: string; onPress: () => void }) {
  const state = useMissionRunState(missionId);
  if (state === null || state === 'not_started') return null;
  return <WideButton label={STOP_LOCATIONS.button} text={STOP_LOCATIONS.button} icon="map-marker-off-outline" onPress={onPress} />;
}

/** Under your callsign and rank here: why it changed, that you set it for this mission, or that it's your account's. */
function youNote(m: Member, accountCallsign: string): string {
  if (m.callsignNote === 'numbered') return `${accountCallsign} is already taken in this mission, so you're ${m.callsign} here. Tap Edit to change it.`;
  if (m.callsignNote === 'kept') return `${accountCallsign} is already taken in this mission, so you're still ${m.callsign} here. Tap Edit to change it.`;
  if (m.missionCallsign || m.missionRank) return 'Set for this mission. Tap Edit to change it.';
  return "Set a different callsign and rank for this mission.";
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
    <View className="min-h-[72px] flex-row items-center gap-4 px-3 py-3">
      <View className="flex-1">
        <Text className="text-lg font-bold text-text">Members can add people</Text>
        <Text className="text-base text-text-muted">{MEMBERS_CAN_INVITE_HINT}</Text>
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

/**
 * Your location: this device's location sharing switch for the mission (on by default), and what it does now: shared in
 * the background too (Always allowed), only while the map is open (with Open Settings to allow Always), not shared
 * because location isn't allowed at all (Open Settings), or not shared (off). While the mission isn't running, nothing
 * is shared, so only the switch shows; likewise while a clear of this device's position is still owed (nothing is sent
 * until it goes through). The status waits for the permission to be read, and is read again whenever the app comes back
 * to the front. Off owes the server a clear of this device's position; on acknowledges the owner's stop already
 * synced, so it stays on.
 */
function YourLocationCard({ missionId }: { missionId: string }) {
  const { colors } = useTheme();
  const runInfo = useMissionRun(missionId);
  const run = runInfo?.run ?? null;
  const running = runInfo?.state === 'running';
  const createdAt = run?.createdAt ?? null;
  const on = useLocationSharing((s) => (createdAt === null ? null : sharingOnIn(s, missionId, createdAt)));
  const clearOwed = useLocationSharing((s) => s.liveClearPending.includes(missionId));
  const permission = useBackgroundPermission();
  if (on === null || run === null) return null;
  const status = yourLocationStatus(on, running, clearOwed, permission);
  const settings = status === YOUR_LOCATION_STATUS.mapOpen || status === YOUR_LOCATION_STATUS.noLocation;
  const change = (next: boolean) => {
    const knownStop = run.locationStoppedAt === null ? null : new Date(run.locationStoppedAt).toISOString();
    setSharing(missionId, next, knownStop);
  };
  return (
    <View testID="team-your-location">
      <TeamCard>
        <View className="min-h-[72px] gap-3 px-3 py-3">
          <View className="flex-row items-center gap-4">
            <View className="flex-1">
              <Text className="text-lg font-bold text-text">{YOUR_LOCATION}</Text>
              {status ? <Text className="text-base text-text-muted">{status}</Text> : null}
            </View>
            <Switch
              accessibilityLabel={YOUR_LOCATION}
              value={on}
              onValueChange={change}
              trackColor={{ false: colors.border, true: colors.accent }}
              thumbColor={colors.text}
              ios_backgroundColor={colors.border}
            />
          </View>
          {settings ? (
            <View className="items-start">
              <SmallButton label={OPEN_SETTINGS} text={OPEN_SETTINGS} onPress={() => void Linking.openSettings()} />
            </View>
          ) : null}
        </View>
      </TeamCard>
    </View>
  );
}

/** Your location's status line; null for none (not running, a clear still owed, or the permission not read yet). */
function yourLocationStatus(on: boolean, running: boolean, clearOwed: boolean, permission: BackgroundPermission | null): string | null {
  if (!on) return YOUR_LOCATION_STATUS.off;
  if (!running || clearOwed || permission === null) return null;
  if (permission === 'always') return YOUR_LOCATION_STATUS.background;
  return permission === 'whenInUse' ? YOUR_LOCATION_STATUS.mapOpen : YOUR_LOCATION_STATUS.noLocation;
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
