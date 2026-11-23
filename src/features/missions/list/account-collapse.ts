import { useCallback, useEffect } from 'react';
import { Easing, Extrapolation, interpolate, ReduceMotion, useSharedValue, withTiming, type SharedValue } from 'react-native-reanimated';

import { getApiUrl } from '@/lib/api/config';
import { useSettings } from '@/stores/settings';

/** How long the account section takes to fold or open. */
export const COLLAPSE_MS = 300;
/** Fast to start, soft to land (the iOS sheet curve): it answers the tap at once and settles without a bump. */
const COLLAPSE_EASING = Easing.bezier(0.32, 0.72, 0, 1);

/**
 * Whether the account section is folded: the remembered choice, ignored when this build has no account server (only
 * RTAP shows, with nothing to fold).
 */
export function useAccountFolded(): boolean {
  const collapsed = useSettings((s) => s.accountCollapsed);
  return collapsed && getApiUrl() !== null;
}

export function useToggleAccount(): () => void {
  const set = useSettings((s) => s.setAccountCollapsed);
  return useCallback(() => set(!useSettings.getState().accountCollapsed), [set]);
}

/**
 * The fold as a value running 0 (open) to 1 (folded), on the UI thread. Starts where it was left, so the screen opens
 * without playing it; instant with Reduce Motion.
 */
export function useCollapseProgress(folded: boolean): SharedValue<number> {
  const progress = useSharedValue(folded ? 1 : 0);
  useEffect(() => {
    progress.set(withTiming(folded ? 1 : 0, { duration: COLLAPSE_MS, easing: COLLAPSE_EASING, reduceMotion: ReduceMotion.System }));
  }, [folded, progress]);
  return progress;
}

// A crossfade that never shows both at once: what is leaving is gone by 45% of the way, what is coming starts at 55%.
export function fadeOpen(p: number): number {
  'worklet';
  return interpolate(p, [0, 0.45], [1, 0], Extrapolation.CLAMP);
}
export function fadeFolded(p: number): number {
  'worklet';
  return interpolate(p, [0.55, 1], [0, 1], Extrapolation.CLAMP);
}
