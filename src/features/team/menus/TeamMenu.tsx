import { useRouter } from 'expo-router';
import { useMemo, useState } from 'react';
import { Keyboard, Text, View } from 'react-native';

import { MenuButton } from '@/components/menu/MenuButton';
import { MenuHeader } from '@/components/menu/MenuHeader';
import { MenuListItem } from '@/components/menu/MenuListItem';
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

import { filterRoster, matchesQuery, rosterRows, searchableOf, youSharing } from '../roster';
import { TeamMarkerIcon } from '../TeamMarkerIcon';

/**
 * The mission's members as the map shows them: each with their marker and a fuller wording of its state (Active · map
 * open, Active · in the background, Last seen …, Not sharing their location), you first. Tapping one with a position centers the map on them, keeping the
 * zoom and the menu open. Search filters everyone, you included, by callsign, rank or name; Manage team opens the Team
 * screen.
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
  const youStatus = youSharing({ locationsOn, switchOn }) ? TEAM_MENU.sharing : TEAM_MENU.youNotSharing;

  return (
    <View className="pt-3">
      <MenuHeader
        title="Team"
        leading={{ label: 'Close', icon: 'close', iconOnly: true, onPress: close }}
        trailing={{ label: searchOpen ? 'Close search' : 'Open search', icon: 'magnify', iconOnly: true, active: searchOpen, onPress: toggleSearch }}
      />
      {!ready ? null : (
        <>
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
            <View>
              {showMe ? (
                <MenuListItem
                  leading={<TeamMarkerIcon state="you" />}
                  title={TEAM_MENU.you(me.name)}
                  subtitle={youStatus}
                  accessibilityValue={{ text: youStatus }}
                  disabled
                />
              ) : null}
              {shown.map(({ publicId, state, name, status, at }) =>
                // No marker, nowhere to center: the row only reads.
                at === null ? (
                  <MenuListItem key={publicId} leading={<TeamMarkerIcon state={state} />} title={name} subtitle={status} accessibilityValue={{ text: status }} disabled />
                ) : (
                  <MenuListItem
                    key={publicId}
                    leading={<TeamMarkerIcon state={state} />}
                    title={name}
                    subtitle={status}
                    accessibilityValue={{ text: status }}
                    onPress={() => useDraft.getState().lookAt(at)}
                  />
                ),
              )}
            </View>
            {trimmed && shown.length === 0 && !showMe ? <Text className="text-sm text-text-muted">{TEAM_MENU.noMatch(trimmed)}</Text> : null}
          </MenuSection>
          <MenuSection>
            <MenuButton label={TEAM_MENU.manage} icon="account-cog-outline" onPress={() => router.push({ pathname: '/team/[missionId]', params: { missionId } })} />
          </MenuSection>
        </>
      )}
    </View>
  );
}

export const teamMenu = defineMenu({ id: 'team', family: 'app', title: 'Team', icon: 'account-group-outline', component: TeamMenu, holdUntilReady: true });
