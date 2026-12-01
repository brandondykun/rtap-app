import { useNavigation, useRouter, type Href } from 'expo-router';
import { useRef } from 'react';
import { ActivityIndicator, View } from 'react-native';

import { LinkGroup, type Link } from '@/components/menu/LinkGroup';
import { FormSheet } from '@/components/ui/FormSheet';
import { useObservable } from '@/hooks/use-observable';
import { useCommandContext } from '@/lib/db/command-context-provider';
import { useMissionIntent, type IntentAction } from '@/features/sharing/mission-intent';
import { useMissionRunState } from '@/features/sharing/mission-run';
import { START_SHARING, STOP_SHARING } from '@/features/sharing/messages';
import { missionActions, observeMissionAccess, type MissionAccess } from '@/features/sharing/roles';
import { observeTeamMission, type TeamMission } from '@/features/sharing/team-data';
import { useAccount } from '@/stores/account';
import { useTheme } from '@/theme/ThemeProvider';

/**
 * A mission's ⋯ on Missions, a form sheet (like the app menu): what can be done with it. Its host (or a mission only on
 * this phone): Start sharing, or Stop sharing and Show mission code while it's shared; then Team, Rename and Delete. A
 * member: Team and Leave. Starting, stopping, deleting and leaving go back to Missions, which does them with its own
 * confirms; the others open their screen in the sheet's place.
 */
export function MissionActionsSheet({ missionId }: { missionId: string }) {
  const ctx = useCommandContext();
  const router = useRouter();
  const navigation = useNavigation();
  const { colors } = useTheme();
  const myPublicId = useAccount((s) => s.user?.public_id ?? null);
  const mission = useObservable<TeamMission | null>(() => observeTeamMission(ctx.db, missionId), null, [ctx, missionId]);
  const access = useObservable<MissionAccess | null>(() => observeMissionAccess(ctx.db, missionId, myPublicId), null, [ctx, missionId, myPublicId]);
  const run = useMissionRunState(missionId);

  // As the app menu does: the sheet goes at once, without its slide down, and the screen opens in its place.
  const leaving = useRef(false);
  const open = (to: Href) => {
    if (leaving.current) return;
    leaving.current = true;
    navigation.setOptions({ animation: 'none' });
    requestAnimationFrame(() => {
      router.back();
      router.push(to);
    });
  };
  // Delete, Leave and Stop sharing confirm in a dialog on Missions. iOS won't show it while this sheet is still sliding
  // down (the dialog silently never appears), so the sheet goes at once, as for open, and Missions asks once it's gone.
  const ask = (action: IntentAction) => {
    if (leaving.current) return;
    leaving.current = true;
    navigation.setOptions({ animation: 'none' });
    requestAnimationFrame(() => {
      router.back();
      requestAnimationFrame(() => useMissionIntent.getState().ask(missionId, action));
    });
  };

  const role = access?.role ?? null;
  const ready = mission !== null && role !== null && run !== null;
  const actions = missionActions(role ?? 'local');
  const hosts = role === 'owner' || role === 'local';
  const sharing = run === 'running';
  const links: Link[] = !ready
    ? []
    : [
        ...(hosts && !sharing ? [{ icon: 'broadcast' as const, title: START_SHARING, subtitle: 'Share it with your team', onPress: () => ask('start') }] : []),
        ...(role === 'owner' && sharing
          ? [
              { icon: 'qrcode' as const, title: 'Show mission code', subtitle: 'For your team to scan and join', onPress: () => open({ pathname: '/team/code/[missionId]', params: { missionId } }) },
              { icon: 'broadcast-off' as const, title: STOP_SHARING, subtitle: 'Everything is kept; start again any time', onPress: () => ask('stop') },
            ]
          : []),
        { icon: 'account-group-outline', title: 'Team', subtitle: 'Members, invites and sharing', onPress: () => open({ pathname: '/team/[missionId]', params: { missionId } }) },
        ...(actions.rename ? [{ icon: 'pencil-outline' as const, title: 'Rename', subtitle: 'Give it a new name', onPress: () => open({ pathname: '/missions/rename/[missionId]', params: { missionId } }) }] : []),
        ...(actions.remove === 'delete' ? [{ icon: 'trash-can-outline' as const, title: 'Delete', subtitle: 'Asks first; it can’t be undone', onPress: () => ask('delete') }] : []),
        ...(actions.remove === 'leave' ? [{ icon: 'logout' as const, title: 'Leave', subtitle: 'Asks first; you can keep a copy', onPress: () => ask('leave') }] : []),
      ];

  return (
    <FormSheet testID="mission-actions" title={mission?.name ?? 'Mission'} onClose={() => router.back()} closeButton>
      {ready ? (
        <LinkGroup links={links} />
      ) : (
        <View className="items-center py-6">
          <ActivityIndicator color={colors['text-muted']} />
        </View>
      )}
    </FormSheet>
  );
}
