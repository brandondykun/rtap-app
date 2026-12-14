import { useNavigation, useRouter } from 'expo-router';
import { useRef, useState } from 'react';
import { Pressable, Text, View } from 'react-native';

import { FormSheet } from '@/components/ui/FormSheet';
import { copyMission } from '@/features/sharing/copy-mission';
import { COPY_FAILED, LOCKED_MESSAGE, lockedTitle, MAKE_A_COPY, OPEN_VIEW_ONLY } from '@/features/sharing/messages';
import { useCommandContext } from '@/lib/db/command-context-provider';
import { useAccount } from '@/stores/account';

/**
 * A member's shared mission that isn't live, tapped on Missions: open it to look at (view only), or make a copy to keep
 * working on your own. Either opens in the sheet's place; ✕ closes it. A copy that fails says so here, to try again.
 */
export function NotLiveSheet({ missionId, name }: { missionId: string; name: string }) {
  const ctx = useCommandContext();
  const router = useRouter();
  const navigation = useNavigation();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const leaving = useRef(false);
  // Closes the sheet without its slide, then opens `missionId` in its place.
  const openInPlace = (id: string) => {
    leaving.current = true;
    navigation.setOptions({ animation: 'none' });
    requestAnimationFrame(() => {
      router.back();
      router.push({ pathname: '/missions/[missionId]', params: { missionId: id } });
    });
  };
  const open = () => {
    if (busy || leaving.current) return;
    openInPlace(missionId);
  };
  const copy = async () => {
    const publicId = useAccount.getState().user?.public_id;
    if (busy || leaving.current || !publicId) return;
    setBusy(true);
    setError(null);
    try {
      openInPlace(await copyMission(ctx.db, missionId, { purpose: 'manual', userPublicId: publicId, now: Date.now() }));
    } catch (e) {
      console.error('[sharing] make a copy failed', e);
      setError(COPY_FAILED);
    } finally {
      setBusy(false);
    }
  };
  return (
    <FormSheet testID="not-live" title={lockedTitle(name)} onClose={() => router.back()} closeButton>
      <View className="gap-3 pb-2">
        <Text className="text-base text-text-muted">{LOCKED_MESSAGE}</Text>
        {error ? <Text className="text-sm text-danger">{error}</Text> : null}
        <View className="mt-2 flex-row gap-3">
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={MAKE_A_COPY}
            accessibilityState={{ disabled: busy, busy }}
            disabled={busy}
            onPress={() => void copy()}
            className={`h-12 flex-1 items-center justify-center rounded-xl border border-border bg-surface-raised px-4 active:opacity-60 ${busy ? 'opacity-50' : ''}`}>
            <Text className="text-base font-bold text-text">{MAKE_A_COPY}</Text>
          </Pressable>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={OPEN_VIEW_ONLY}
            accessibilityState={{ disabled: busy }}
            disabled={busy}
            onPress={open}
            className={`h-12 flex-1 items-center justify-center rounded-xl bg-accent px-4 active:opacity-60 ${busy ? 'opacity-50' : ''}`}>
            <Text className="text-base font-bold text-on-accent">{OPEN_VIEW_ONLY}</Text>
          </Pressable>
        </View>
      </View>
    </FormSheet>
  );
}
