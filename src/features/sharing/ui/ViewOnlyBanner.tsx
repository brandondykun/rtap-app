import { useRouter } from 'expo-router';
import { useRef } from 'react';
import { Text, View } from 'react-native';

import { MenuButton } from '@/components/menu/MenuButton';
import { glassHalo } from '@/components/ui/glass';
import { notifyError } from '@/features/feedback/feedback';
import { useCommandContext } from '@/lib/db/command-context-provider';
import { useAccount } from '@/stores/account';
import { useMenu } from '@/stores/menu';
import { useTheme } from '@/theme/ThemeProvider';

import { copyMission } from '../copy-mission';

export const VIEW_ONLY_TEXT = 'Your subscription has ended. This shared mission is view-only.';
const COPY_FAILED = 'Could not make a copy.';

/**
 * On the map of a shared mission the user can only look at (a member whose subscription has ended): why the editing
 * tools are off, and Make a copy, which copies the mission ("<name> (copy)", the user's own, editable) and opens it.
 * Positioned by MapTopLeft.
 */
export function ViewOnlyBanner({ missionId }: { missionId: string }) {
  const ctx = useCommandContext();
  const router = useRouter();
  const { colors } = useTheme();
  const halo = glassHalo(colors);
  const busy = useRef(false);

  const makeCopy = async () => {
    const publicId = useAccount.getState().user?.public_id;
    if (busy.current || !publicId) return;
    busy.current = true;
    try {
      const copy = await copyMission(ctx.db, missionId, { purpose: 'manual', userPublicId: publicId, now: Date.now() });
      useMenu.getState().closeMenu();
      router.replace({ pathname: '/missions/[missionId]', params: { missionId: copy } });
    } catch (error) {
      console.error('[sharing] make a copy failed', error);
      notifyError(COPY_FAILED);
    } finally {
      busy.current = false;
    }
  };

  return (
    <View testID="view-only-banner" className="flex-row items-center gap-3 rounded-2xl bg-surface-glass p-2 pl-4">
      <Text style={halo} className="flex-1 text-sm text-text">
        {VIEW_ONLY_TEXT}
      </Text>
      <MenuButton compact label="Make a copy" icon="content-copy" onPress={() => void makeCopy()} />
    </View>
  );
}
