import { useEffect, useState, type ReactNode } from 'react';
import { View } from 'react-native';
import Animated, { Easing, ReduceMotion, useAnimatedStyle, useSharedValue, withTiming } from 'react-native-reanimated';
import { scheduleOnRN } from 'react-native-worklets';

/** As long as the account section's fold, on the same curve, so the missions screen moves as one. */
export const REVEAL_MS = 300;
const REVEAL_EASING = Easing.bezier(0.32, 0.72, 0, 1);
const OUT_OF_FLOW = { position: 'absolute', top: 0, left: 0, right: 0 } as const;

/**
 * One frame, `p` 0 (closed) to 1 (open), for content `height` tall: the box is that share of the height, and the content
 * rides on its bottom edge, so its bottom (a field's outline) shows the whole way and it seems to slide out from under
 * what is above. It fades in as it comes.
 */
export function revealFrame(p: number, height: number): { height: number; opacity: number; translateY: number } {
  'worklet';
  return { height: height * p, opacity: p, translateY: height * (p - 1) };
}

/**
 * Opens and closes a section in place: its height grows or shrinks while it slides out from under what is above it (or
 * back under) and fades, so what is under it slides rather than jumps. Closed, nothing is there; while closing it is out of reach of touch and screen
 * readers. Open and at rest it is at its natural height, so it can change size on its own. Instant with Reduce Motion.
 */
export function Reveal({ shown, testID, children }: { shown: boolean; testID?: string; children: ReactNode }) {
  // Kept until the close has played out.
  const [present, setPresent] = useState(shown);
  if (shown && !present) setPresent(true);
  // Open and done opening: in the layout at its natural height. Otherwise it is measured out of the layout, so the
  // growing or shrinking box can't squeeze it.
  const [settled, setSettled] = useState(shown);
  if (!shown && settled) setSettled(false);
  const [height, setHeight] = useState<number | null>(null);
  const progress = useSharedValue(shown ? 1 : 0);

  useEffect(() => {
    progress.set(
      withTiming(shown ? 1 : 0, { duration: REVEAL_MS, easing: REVEAL_EASING, reduceMotion: ReduceMotion.System }, (finished) => {
        if (!finished) return;
        if (shown) scheduleOnRN(setSettled, true);
        else scheduleOnRN(setPresent, false);
      }),
    );
  }, [shown, progress]);

  const style = useAnimatedStyle(() => {
    if (settled) return { height: 'auto', opacity: 1, transform: [{ translateY: 0 }] };
    const f = revealFrame(progress.get(), height ?? 0);
    return { height: f.height, opacity: f.opacity, transform: [{ translateY: f.translateY }] };
  }, [settled, height]);

  if (!present) return null;
  return (
    <Animated.View
      testID={testID}
      style={[{ overflow: 'hidden' }, style]}
      pointerEvents={shown ? 'auto' : 'none'}
      accessibilityElementsHidden={!shown}
      importantForAccessibility={shown ? 'auto' : 'no-hide-descendants'}>
      <View
        style={settled ? undefined : OUT_OF_FLOW}
        onLayout={(e) => {
          const next = e.nativeEvent.layout.height;
          if (next > 0) setHeight(next);
        }}>
        {children}
      </View>
    </Animated.View>
  );
}
