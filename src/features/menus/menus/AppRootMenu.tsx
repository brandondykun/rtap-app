import Constants from 'expo-constants';
import { useRouter } from 'expo-router';
import { Fragment } from 'react';
import { Pressable, Text, View } from 'react-native';
import { map } from 'rxjs';

import { MenuHeader } from '@/components/menu/MenuHeader';
import { Icon, type IconName } from '@/components/ui/Icon';
import { AccountsNoteCard } from '@/features/account/AccountsNoteCard';
import { CurrentMissionCard } from '@/features/missions/list/CurrentMissionCard';
import { observeMissionAccess } from '@/features/sharing/roles';
import { useObservable } from '@/hooks/use-observable';
import { useCommandContext } from '@/lib/db/command-context-provider';
import { useAccount } from '@/stores/account';
import { useMenu } from '@/stores/menu';
import { useTheme } from '@/theme/ThemeProvider';

import { defineMenu, type MenuComponentProps } from '../define-menu';

type Link = { icon: IconName; title: string; subtitle: string; onPress: () => void };

/** Rows in one bordered group, split by hairlines: an amber icon in a tile, a title over a muted line, a chevron. */
function LinkGroup({ links }: { links: readonly Link[] }) {
  const { colors } = useTheme();
  return (
    <View testID="menu-links" className="overflow-hidden rounded-2xl border border-border bg-surface-sunken">
      {links.map((link, i) => (
        <Fragment key={link.title}>
          {i > 0 ? <View className="h-px bg-border" /> : null}
          <Pressable accessibilityRole="button" accessibilityLabel={link.title} accessibilityHint={link.subtitle} onPress={link.onPress} className="flex-row items-center gap-4 p-4 active:opacity-60">
            <View className="h-12 w-12 items-center justify-center rounded-xl border border-border bg-surface-raised">
              <Icon name={link.icon} size={22} color={colors.accent} />
            </View>
            <View className="flex-1">
              <Text className="text-lg font-bold text-text">{link.title}</Text>
              <Text numberOfLines={1} className="text-sm text-text-muted">
                {link.subtitle}
              </Text>
            </View>
            <Icon name="chevron-right" size={20} color={colors['text-muted']} />
          </Pressable>
        </Fragment>
      ))}
    </View>
  );
}

export function AppRootMenu({ missionId }: MenuComponentProps<'app.root'>) {
  const router = useRouter();
  const close = useMenu((s) => s.closeMenu);
  const openMenu = useMenu((s) => s.openMenu);
  const switchMission = () => {
    // The mission screen pictures the map as it is removed (useMissionSnapshot's beforeRemove) and
    // closes the menu as it unmounts. Closing here would run first (the router acts after the next
    // render), sliding the map back to full width and dropping the panel the picture is cropped by.
    if (router.canGoBack()) router.back();
    else router.replace('/');
  };
  const version = Constants.expoConfig?.version;
  const email = useAccount((s) => s.user?.email ?? null);
  const teamSubtitle = useTeamSubtitle(missionId);
  // Sign in and Account open over the menu, so back returns to it; signing in closes it.
  const signIn = () => router.push('/account/sign-in?from=menu');
  const openAccount = () => {
    useAccount.getState().answerAccountsNote();
    if (email === null) signIn();
    else router.push('/account');
  };
  return (
    // A little room between the pinned header and the first row.
    <View className="gap-4 px-4 pt-3">
      <MenuHeader title="Menu" leading={{ label: 'Close', icon: 'close', iconOnly: true, onPress: close }} badge="RTAP" />
      <AccountsNoteCard onSignIn={signIn} />
      <CurrentMissionCard missionId={missionId} onSwitch={switchMission} />
      <LinkGroup
        links={[
          {
            icon: 'account-group-outline',
            title: 'Team',
            subtitle: teamSubtitle,
            // A full screen over the map, like About: back returns to the map.
            onPress: () => {
              close();
              router.push({ pathname: '/team/[missionId]', params: { missionId } });
            },
          },
          { icon: 'account-circle-outline', title: 'Account', subtitle: email ?? 'Sign in or create an account', onPress: openAccount },
          { icon: 'cog-outline', title: 'Settings', subtitle: 'Grid format, units, display', onPress: () => openMenu('settings', {}) },
          {
            icon: 'information-outline',
            title: 'About',
            subtitle: version ? `Toolbar guide · version ${version}` : 'Toolbar guide',
            onPress: () => {
              close();
              router.push('/about');
            },
          },
        ]}
      />
    </View>
  );
}

/** The Team row's line: how many are in the mission once it has teammates, else the invitation to share it. */
function useTeamSubtitle(missionId: string): string {
  const ctx = useCommandContext();
  const myPublicId = useAccount((s) => s.user?.public_id ?? null);
  const count = useObservable(() => observeMissionAccess(ctx.db, missionId, myPublicId).pipe(map((a) => a.members.length)), 0, [ctx, missionId, myPublicId]);
  return count > 1 ? `${count} members` : 'Share this mission';
}

export const appRootMenu = defineMenu({ id: 'app.root', family: 'app', title: 'Menu', icon: 'menu', component: AppRootMenu });
