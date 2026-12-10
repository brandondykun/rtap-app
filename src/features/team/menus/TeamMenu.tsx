import { useRouter } from 'expo-router';
import { useEffect, useMemo, useState } from 'react';
import { Keyboard, Text, View } from 'react-native';

import { MenuButton } from '@/components/menu/MenuButton';
import { MenuHeader } from '@/components/menu/MenuHeader';
import { MenuListItem } from '@/components/menu/MenuListItem';
import { MenuSection } from '@/components/menu/MenuSection';
import { usePanelReady } from '@/components/menu/panel-header-slot';
import { TextField } from '@/components/ui/TextField';
import { TEAM_MENU } from '@/features/live/messages';
import { AGE_TICK_MS } from '@/features/map/layers/TeammatesLayer';
import { defineMenu, type MenuComponentProps } from '@/features/menus/define-menu';
import { useMenuEntryState } from '@/features/menus/menu-entry-memory';
import { useMissionRun } from '@/features/sharing/mission-run';
import { memberName, observeMissionAccess, type MissionAccess } from '@/features/sharing/roles';
import { useRememberedObservable } from '@/hooks/use-observable';
import { useCommandContext } from '@/lib/db/command-context-provider';
import { useAccount } from '@/stores/account';
import { useDraft } from '@/stores/draft';
import { sharingOnIn, useLocationSharing } from '@/stores/location-sharing';
import { useMenu } from '@/stores/menu';
import { useTeammates } from '@/stores/teammates';

import { filterRoster, rosterRows, youSharing } from '../roster';
import { TeamMarkerIcon } from '../TeamMarkerIcon';

/**
 * The mission's members as the map shows them: each with their marker and the map's words for it (Map open,
 * Background, last seen, Not sharing), You first. Tapping one with a position centers the map on them, keeping the
 * zoom and the menu open. Search filters the others by callsign or rank; Manage team opens the Team screen.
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
  // The panel opens once the members are read (`holdUntilReady`), so it sizes to the list once.
  usePanelReady(access !== null);
  const runInfo = useMissionRun(missionId);
  const createdAt = runInfo?.run.createdAt ?? null;
  // As the live socket decides: the mission runs and live locations are available.
  const locationsOn = runInfo?.state === 'running' && liveOn && ctx.synced;
  const switchOn = useLocationSharing((s) => createdAt !== null && sharingOnIn(s, missionId, createdAt) && !s.liveClearPending.includes(missionId));
  const teammates = useTeammates((s) => s.byPublicId);
  const teammatesMissionId = useTeammates((s) => s.missionId);
  // The ages tick as the map's labels do.
  const [now, setNow] = useState(Date.now);
  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), AGE_TICK_MS);
    return () => clearInterval(timer);
  }, []);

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
  const me = members?.find((m) => m.publicId === myPublicId) ?? null;
  const trimmed = query.trim();

  return (
    <View className="pt-3">
      <MenuHeader
        title="Team"
        leading={{ label: 'Close', icon: 'close', iconOnly: true, onPress: close }}
        trailing={{ label: searchOpen ? 'Close search' : 'Open search', icon: 'magnify', iconOnly: true, active: searchOpen, onPress: toggleSearch }}
      />
      {access === null ? null : (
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
            {locationsOn ? null : <Text className="text-sm text-text-muted">{TEAM_MENU.notRunning}</Text>}
            <View>
              {me ? (
                <MenuListItem
                  leading={<TeamMarkerIcon state="you" />}
                  title={memberName(me)}
                  subtitle={youSharing({ locationsOn, switchOn }) ? 'Sharing' : 'Not sharing'}
                  disabled
                />
              ) : null}
              {shown.map(({ publicId, state, name, status, at }) =>
                // No marker, nowhere to center: the row only reads.
                at === null ? (
                  <MenuListItem key={publicId} leading={<TeamMarkerIcon state={state} />} title={name} subtitle={status} disabled />
                ) : (
                  <MenuListItem key={publicId} leading={<TeamMarkerIcon state={state} />} title={name} subtitle={status} onPress={() => useDraft.getState().lookAt(at)} />
                ),
              )}
            </View>
            {trimmed && shown.length === 0 ? <Text className="text-sm text-text-muted">{TEAM_MENU.noMatch(trimmed)}</Text> : null}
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
