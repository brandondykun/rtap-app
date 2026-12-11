import { useRouter } from 'expo-router';
import { type ReactNode, useMemo, useState } from 'react';
import { Keyboard, Pressable, Text, View } from 'react-native';

import { MenuHeader } from '@/components/menu/MenuHeader';
import { MenuSection } from '@/components/menu/MenuSection';
import { usePanelReady } from '@/components/menu/panel-header-slot';
import { TextField } from '@/components/ui/TextField';
import { useAgeNow } from '@/features/live/age';
import { TEAM_MENU } from '@/features/live/messages';
import { defineMenu, type MenuComponentProps } from '@/features/menus/define-menu';
import { useMenuEntryState } from '@/features/menus/menu-entry-memory';
import { useMissionRun } from '@/features/sharing/mission-run';
import { observeMissionAccess, type MissionAccess } from '@/features/sharing/roles';
import { useRememberedObservable } from '@/hooks/use-observable';
import { useCommandContext } from '@/lib/db/command-context-provider';
import { useAccount } from '@/stores/account';
import { useDraft } from '@/stores/draft';
import { sharingOnIn, useLocationSharing } from '@/stores/location-sharing';
import { useMenu } from '@/stores/menu';
import { useTeammates } from '@/stores/teammates';

import { filterRoster, type MarkerState, matchesQuery, rosterRows, searchableOf, youSharing } from '../roster';
import { TeamMarkerIcon } from '../TeamMarkerIcon';
import { statusMark, TeamStatus } from '../TeamStatus';

/**
 * The mission's members as the map shows them: each with their marker and a fuller wording of its state (Active · map
 * open, Active · in the background, Last seen …, Not sharing their location), you first on a darker card. Tapping one
 * with a position centers the map on them, keeping the zoom and the menu open. The header counts the members; its
 * Search filters everyone, you included, by callsign, rank or name, and its Manage team opens the Team screen.
 */
export function TeamMenu({ missionId }: MenuComponentProps<'team'>) {
  const ctx = useCommandContext();
  const router = useRouter();
  const close = useMenu((s) => s.closeMenu);
  const myPublicId = useAccount((s) => s.user?.public_id ?? null);
  const liveOn = useAccount((s) => s.user?.live_locations === true);
  // The same query and key as the map's markers. Null until read: no row shows before the member list is known.
  const access = useRememberedObservable<MissionAccess | null>(
    ctx.db,
    `mission-access:${missionId}:${myPublicId ?? ''}`,
    () => observeMissionAccess(ctx.db, missionId, myPublicId),
    null,
    [ctx, missionId, myPublicId],
  );
  const runInfo = useMissionRun(missionId);
  // The panel opens once the members and whether the mission runs are read (`holdUntilReady`), so it sizes to the list
  // once, with or without the not-running line.
  const ready = access !== null && runInfo !== null;
  usePanelReady(ready);
  const createdAt = runInfo?.run.createdAt ?? null;
  const running = runInfo?.state === 'running';
  // As the live socket decides: the mission runs and live locations are available.
  const locationsOn = running && liveOn && ctx.synced;
  const switchOn = useLocationSharing((s) => createdAt !== null && sharingOnIn(s, missionId, createdAt) && !s.liveClearPending.includes(missionId));
  const teammates = useTeammates((s) => s.byPublicId);
  const teammatesMissionId = useTeammates((s) => s.missionId);
  // The map's clock: the menu and the markers agree on who is stale and how long ago.
  const now = useAgeNow();

  const [query, setQuery] = useMenuEntryState('query', '');
  const [searchOpen, setSearchOpen] = useMenuEntryState('searchOpen', false);
  // Focus only when the user opens search, not when the menu comes back with it still open.
  const [focusSearch, setFocusSearch] = useState(false);
  const toggleSearch = () => {
    if (searchOpen) {
      setQuery('');
      setSearchOpen(false);
      Keyboard.dismiss();
    } else {
      setFocusSearch(true);
      setSearchOpen(true);
    }
  };

  const members = access?.members;
  const rows = useMemo(
    () => (members ? rosterRows({ members, teammates, teammatesMissionId, missionId, myPublicId, nowMs: now, locationsOn }) : []),
    [members, teammates, teammatesMissionId, missionId, myPublicId, now, locationsOn],
  );
  const shown = useMemo(() => filterRoster(rows, query), [rows, query]);
  const meMember = members?.find((m) => m.publicId === myPublicId) ?? null;
  const me = meMember ? searchableOf(meMember) : null;
  // Search narrows your own row too: it stays only while it matches.
  const showMe = me !== null && matchesQuery(me, query);
  const trimmed = query.trim();

  const youOn = youSharing({ locationsOn, switchOn });
  const youStatus = youOn ? TEAM_MENU.sharing : TEAM_MENU.youNotSharing;
  const manage = () => router.push({ pathname: '/team/[missionId]', params: { missionId } });

  return (
    <View className="pt-3">
      <MenuHeader
        title="Team"
        count={members ? { value: members.length, label: TEAM_MENU.countLabel(members.length) } : undefined}
        leading={{ label: 'Close', icon: 'close', iconOnly: true, onPress: close }}
        secondary={{ label: searchOpen ? 'Close search' : 'Open search', icon: 'magnify', iconOnly: true, active: searchOpen, onPress: toggleSearch }}
        trailing={{ label: TEAM_MENU.manage, icon: 'account-cog-outline', iconOnly: true, onPress: manage }}
      />
      {!ready ? null : (
        <MenuSection>
          {searchOpen ? (
            <TextField
              icon="magnify"
              clearable
              autoFocus={focusSearch}
              accessibilityLabel="Search"
              value={query}
              onChangeText={setQuery}
              placeholder={TEAM_MENU.searchPlaceholder}
              autoCapitalize="characters"
              autoCorrect={false}
            />
          ) : null}
          {/* Only when it isn't running: running with live locations unavailable, the rows' Not sharing says enough. */}
          {running ? null : <Text className="text-sm text-text-muted">{TEAM_MENU.notRunning}</Text>}
          {showMe ? (
            <View testID="team-you-card" className="rounded-xl border border-border bg-surface-sunken px-3">
              <TeamRow
                label={TEAM_MENU.you(me.name)}
                title={me.name}
                pill
                state="you"
                status={youStatus}
                line={youOn ? <TeamStatus mark="active" detail={TEAM_MENU.sharingDetail} /> : <TeamStatus mark="off" text={youStatus} />}
                first
              />
            </View>
          ) : null}
          <View>
            {shown.map(({ publicId, state, name, status, at }, i) => (
              <TeamRow
                key={publicId}
                label={name}
                title={name}
                state={state}
                status={status}
                line={<TeamStatus mark={statusMark(state)} detail={DETAIL[state]} text={status} />}
                first={i === 0}
                // No marker, nowhere to center: the row only reads.
                onPress={at === null ? undefined : () => useDraft.getState().lookAt(at)}
              />
            ))}
          </View>
          {trimmed && shown.length === 0 && !showMe ? <Text className="text-sm text-text-muted">{TEAM_MENU.noMatch(trimmed)}</Text> : null}
        </MenuSection>
      )}
    </View>
  );
}

/** The muted words after an active row's green "Active". */
const DETAIL: Partial<Record<MarkerState, string>> = { live: TEAM_MENU.mapOpenDetail, background: TEAM_MENU.backgroundDetail };

/**
 * One member: their map marker, callsign (with a YOU pill on your own), and status line. Pressable only with
 * `onPress`; screen readers hear the label, then the full status as its value. A thin line above all but the first.
 */
function TeamRow({
  label,
  title,
  pill = false,
  state,
  status,
  line,
  first,
  onPress,
}: {
  label: string;
  title: string;
  pill?: boolean;
  state: MarkerState | 'you';
  status: string;
  line: ReactNode;
  first: boolean;
  onPress?: () => void;
}) {
  const disabled = !onPress;
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityValue={{ text: status }}
      accessibilityState={disabled ? { disabled: true } : undefined}
      disabled={disabled}
      onPress={onPress}
      className={`${disabled ? '' : 'active:opacity-60 '}flex-row items-center gap-3 py-3 ${first ? '' : 'border-t border-border'}`}>
      <TeamMarkerIcon state={state} />
      <View className="flex-1 gap-0.5">
        <View className="flex-row items-center gap-2">
          <Text numberOfLines={1} className="shrink font-mono-bold text-base text-text">
            {title}
          </Text>
          {pill ? (
            <View className="rounded-md bg-self-subtle px-1.5 py-0.5">
              <Text className="font-mono-bold text-xs uppercase tracking-widest text-self">{TEAM_MENU.youPill}</Text>
            </View>
          ) : null}
        </View>
        {line}
      </View>
    </Pressable>
  );
}

export const teamMenu = defineMenu({ id: 'team', family: 'app', title: 'Team', icon: 'account-group-outline', component: TeamMenu, holdUntilReady: true });
