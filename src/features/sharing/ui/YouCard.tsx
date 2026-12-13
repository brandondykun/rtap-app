import { Linking, Pressable, Switch, Text, View } from 'react-native';

import { Icon } from '@/components/ui/Icon';
import { useBackgroundPermission, type BackgroundPermission } from '@/features/live/background/permission';
import { OPEN_SETTINGS, TEAM_MENU, YOUR_LOCATION, YOUR_LOCATION_STATUS } from '@/features/live/messages';
import { setSharing } from '@/features/live/sharing-switch';
import { teammateSidc } from '@/features/symbology/presets';
import { RoleSymbolImage } from '@/features/symbology/RoleSymbolImage';
import { youDetail } from '@/features/team/roster';
import { sharingOnIn, useLocationSharing } from '@/stores/location-sharing';
import { useTheme } from '@/theme/ThemeProvider';

import { useMissionRun, type RunState } from '../mission-run';
import { memberName, type Member } from '../roles';
import { TeamCard, TeamSection } from './team-parts';

type Props = {
  missionId: string;
  me: Member;
  /** Your account's callsign, for the note when this mission changed yours. */
  accountCallsign: string;
  /** Live locations are on for the account: Your location shows. */
  liveOn: boolean;
  onEdit: () => void;
  /** A member's Leave mission (the owner can't leave; they delete the mission from Missions). */
  onLeave: (() => void) | null;
};

/**
 * Team's You card: the role symbol your team sees, your callsign, your rank and role (or Add rank and role), why the
 * mission changed your callsign when it did, Edit; then Your location; then, for a member, Leave mission.
 */
export function YouCard({ missionId, me, accountCallsign, liveOn, onEdit, onLeave }: Props) {
  const { colors } = useTheme();
  const detail = youDetail(me.rank, me.missionRole, me.missionLeader);
  const note = callsignNote(me, accountCallsign);
  return (
    <TeamSection testID="team-you" label="You">
      <TeamCard>
        <View className="min-h-[68px] flex-row items-center gap-3 px-4 py-3">
          <RoleSymbolImage sidc={teammateSidc(me.missionRole, me.missionLeader)} width={40} height={32} />
          <View className="flex-1 gap-0.5">
            <Text testID="team-you-callsign" numberOfLines={1} className="font-mono-bold text-lg uppercase tracking-[1.5px] text-text">
              {memberName(me)}
            </Text>
            {detail ? (
              <Text testID="team-you-detail" numberOfLines={1} className="text-sm text-text-muted">
                {detail.rank ? <Text className="font-mono-bold text-text-body">{detail.rank}</Text> : null}
                {detail.rank ? ` · ${detail.rest}` : detail.rest}
              </Text>
            ) : (
              <Pressable accessibilityRole="button" accessibilityLabel={TEAM_MENU.addRankAndRole} onPress={onEdit} className="self-start active:opacity-60">
                <Text testID="team-you-detail" className="text-sm font-semibold text-accent">
                  {TEAM_MENU.addRankAndRole}
                </Text>
              </Pressable>
            )}
            {note ? (
              <Text testID="team-you-note" className="text-sm text-text-muted">
                {note}
              </Text>
            ) : null}
          </View>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Edit your callsign, rank and role in this mission"
            onPress={onEdit}
            className="h-10 flex-row items-center gap-1.5 rounded-xl border border-border bg-surface-sunken px-3 active:opacity-60">
            <Icon name="pencil-outline" size={16} color={colors.text} />
            <Text className="text-sm font-bold text-text">Edit</Text>
          </Pressable>
        </View>
        {liveOn ? <YourLocationRow missionId={missionId} /> : null}
        {onLeave ? (
          <Pressable accessibilityRole="button" accessibilityLabel="Leave mission" onPress={onLeave} className="min-h-[52px] flex-row items-center gap-3 px-4 active:opacity-60">
            <Icon name="logout" size={20} color={colors.danger} />
            <Text className="text-base font-bold text-danger">Leave mission</Text>
          </Pressable>
        ) : null}
      </TeamCard>
    </TeamSection>
  );
}

/** The third line, only when the mission changed your callsign: why, and that Edit changes it. */
function callsignNote(m: Member, accountCallsign: string): string | null {
  if (m.callsignNote === 'numbered') return `${accountCallsign} is already taken in this mission, so you're ${m.callsign} here. Tap Edit to change it.`;
  if (m.callsignNote === 'kept') return `${accountCallsign} is already taken in this mission, so you're still ${m.callsign} here. Tap Edit to change it.`;
  return null;
}

/**
 * Your location: this device's location sharing switch for the mission (on by default), and what it does now: shared in
 * the background too (Always allowed), only while the map is open (with Open Settings to allow Always), not shared
 * because location isn't allowed at all (Open Settings), or not shared (off). While the mission isn't running, on waits
 * for it: shared once sharing starts, or paused while it's ended or stopped. Nothing shows while a clear of this
 * device's position is still owed (nothing is sent until it goes through), or before the permission is read; it's read
 * again whenever the app comes back to the front. Off owes the server a clear of this device's position; on
 * acknowledges the owner's stop already synced, so it stays on.
 */
function YourLocationRow({ missionId }: { missionId: string }) {
  const { colors } = useTheme();
  const runInfo = useMissionRun(missionId);
  const run = runInfo?.run ?? null;
  const createdAt = run?.createdAt ?? null;
  const on = useLocationSharing((s) => (createdAt === null ? null : sharingOnIn(s, missionId, createdAt)));
  const clearOwed = useLocationSharing((s) => s.liveClearPending.includes(missionId));
  const permission = useBackgroundPermission();
  if (on === null || run === null || runInfo === null) return null;
  const status = yourLocationStatus(on, runInfo.state, clearOwed, permission);
  const settings = status === YOUR_LOCATION_STATUS.mapOpen || status === YOUR_LOCATION_STATUS.noLocation;
  const change = (next: boolean) => {
    const knownStop = run.locationStoppedAt === null ? null : new Date(run.locationStoppedAt).toISOString();
    setSharing(missionId, next, knownStop);
  };
  return (
    <View testID="team-your-location" className="min-h-[72px] gap-3 px-4 py-3">
      <View className="flex-row items-center gap-4">
        <View className="flex-1 gap-0.5">
          <Text className="text-base font-semibold text-text">{YOUR_LOCATION}</Text>
          {status ? <Text className="text-sm text-text-muted">{status}</Text> : null}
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
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={OPEN_SETTINGS}
            onPress={() => void Linking.openSettings()}
            className="h-10 items-center justify-center rounded-xl border border-border bg-surface-raised px-3 active:opacity-60">
            <Text className="text-base font-bold text-text">{OPEN_SETTINGS}</Text>
          </Pressable>
        </View>
      ) : null}
    </View>
  );
}

/** Your location's status line; null for none (a clear still owed, or the permission not read yet while running). */
function yourLocationStatus(on: boolean, state: RunState, clearOwed: boolean, permission: BackgroundPermission | null): string | null {
  if (!on) return YOUR_LOCATION_STATUS.off;
  if (clearOwed) return null;
  if (state === 'not_started') return YOUR_LOCATION_STATUS.notStarted;
  if (state === 'ended') return YOUR_LOCATION_STATUS.ended;
  if (state === 'stopped') return YOUR_LOCATION_STATUS.stopped;
  if (permission === null) return null;
  if (permission === 'always') return YOUR_LOCATION_STATUS.background;
  return permission === 'whenInUse' ? YOUR_LOCATION_STATUS.mapOpen : YOUR_LOCATION_STATUS.noLocation;
}
