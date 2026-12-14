import { TEAM_MENU } from '@/features/live/messages';
import { useRouter } from 'expo-router';
import { View } from 'react-native';

import { LinkGroup } from '@/components/menu/LinkGroup';
import { MenuHeader } from '@/components/menu/MenuHeader';
import { AccountsNoteCard } from '@/features/account/AccountsNoteCard';
import { BackToMissionsRow } from '@/features/missions/list/BackToMissionsRow';
import { observeMissionAccess, type MissionAccess } from '@/features/sharing/roles';
import { useWaitingCount } from '@/features/sharing/use-invites';
import { useRememberedObservable } from '@/hooks/use-observable';
import { useCommandContext } from '@/lib/db/command-context-provider';
import { useAccount } from '@/stores/account';
import { useMenu } from '@/stores/menu';

import { defineMenu, type MenuComponentProps } from '../define-menu';

export function AppRootMenu({ missionId }: MenuComponentProps<'app.root'>) {
  const router = useRouter();
  const close = useMenu((s) => s.closeMenu);
  const switchMission = () => {
    // The mission screen pictures the map as it is removed (useMissionSnapshot's beforeRemove) and
    // closes the menu as it unmounts. Closing here would run first (the router acts after the next
    // render), sliding the map back to full width and dropping the panel the picture is cropped by.
    if (router.canGoBack()) router.back();
    else router.replace('/');
  };
  const teamSubtitle = useTeamSubtitle(missionId);
  const waiting = useWaitingCount(missionId);
  // Sign in opens over the menu, so back returns to it; signing in closes it. (Account and About are on the missions
  // screen's menu.)
  const signIn = () => router.push('/account/sign-in?from=menu');
  return (
    // A little room between the pinned header and the first row.
    <View className="gap-4 px-4 pt-3">
      <MenuHeader title="Menu" leading={{ label: 'Close', icon: 'close', iconOnly: true, onPress: close }} badge="RTAP" />
      <AccountsNoteCard onSignIn={signIn} />
      <BackToMissionsRow missionId={missionId} onPress={switchMission} />
      <LinkGroup
        links={[
          {
            // Manage team, as the Team menu's own button says it (and its icon): the toolbar's TEAM is the menu of who is
            // on the map; this opens the screen to manage them.
            icon: 'account-cog-outline',
            title: TEAM_MENU.manage,
            subtitle: teamSubtitle,
            count: waiting > 0 ? { value: waiting, label: TEAM_MENU.requestsWaiting(waiting), testID: 'manage-team-row-count' } : undefined,
            // Over the map; the screen closes this menu once it's in (useCloseMenuOnceShown), so it opens at once.
            onPress: () => router.push({ pathname: '/team/[missionId]', params: { missionId } }),
          },
          {
            icon: 'cog-outline',
            title: 'Settings',
            subtitle: 'Grid format, units, display',
            // As Manage team.
            onPress: () => router.push('/settings'),
          },
        ]}
      />
    </View>
  );
}

/**
 * The Manage team row's line: how many are in the mission once it has teammates, else the invitation to share it. Read from the
 * mission's access as the map already remembers it (the same key as useMissionAccess), so it's right when the menu
 * opens; not known yet, an empty line rather than a guess.
 */
function useTeamSubtitle(missionId: string): string {
  const ctx = useCommandContext();
  const myPublicId = useAccount((s) => s.user?.public_id ?? null);
  const access = useRememberedObservable<MissionAccess | null>(
    ctx.db,
    `mission-access:${missionId}:${myPublicId ?? ''}`,
    () => observeMissionAccess(ctx.db, missionId, myPublicId),
    null,
    [ctx, missionId, myPublicId],
  );
  if (access === null) return '';
  return access.members.length > 1 ? `${access.members.length} members` : 'Share this mission';
}

export const appRootMenu = defineMenu({ id: 'app.root', family: 'app', title: 'Menu', icon: 'menu', component: AppRootMenu });
