import { useEffect, useState, type ReactNode } from 'react';
import { PixelRatio } from 'react-native';
import Animated, { Easing, ReduceMotion, useAnimatedStyle, useSharedValue, withDelay, withTiming } from 'react-native-reanimated';
import { scheduleOnRN } from 'react-native-worklets';

/** As long as the account section's fold, on the same curve, so the missions screen moves as one. */
export const REVEAL_MS = 300;
const REVEAL_EASING = Easing.bezier(0.32, 0.72, 0, 1);
const OUT_OF_FLOW = { position: 'absolute', top: 0, left: 0, right: 0 } as const;

/** The content's fade, after the room has opened or before it closes: quick, so it doesn't drag. */
export const REVEAL_FADE_MS = 150;

/**
 * When the fade in starts, into the room's opening: by then its eased height is nearly all there, and waiting for the
 * very end reads as a stop before the content appears.
 */
const REVEAL_SETTLING_MS = Math.round(REVEAL_MS * 0.6);

type Step = { delay: number; duration: number };

/** The screen's pixels per point. */
const PIXEL_RATIO = PixelRatio.get();

/**
 * The room's height at `p` (0 closed, 1 open) for content `height` tall, in whole screen pixels. The phone snaps every
 * edge to a pixel; left to it, a height just short of the end (23.64 of 23.67) can land a pixel short on one frame and
 * back on the next, a last nudge of what is under it. Rounded here it only ever steps toward its end. `ratio` is passed in
 * (PIXEL_RATIO), never a default: a worklet carries over the outside values its body names, and a default's aren't.
 */
export function roomHeight(p: number, height: number, ratio: number): number {
  'worklet';
  return Math.round(height * p * ratio) / ratio;
}
/**
 * When the room (the height) and the fade run. Closing: the content fades out, then the room closes. Opening: the room
 * opens, and the content fades in whole as it settles. So the content is never shown cut off part way. Opening waits out the length
 * of a closing fade first, so that when one section opens as another closes (search opening as the account section
 * folds), both rooms move together and the screen's height holds steady rather than growing and shrinking back.
 */
export function revealSteps(shown: boolean): { room: Step; fade: Step } {
  return shown
    ? { room: { delay: REVEAL_FADE_MS, duration: REVEAL_MS }, fade: { delay: REVEAL_FADE_MS + REVEAL_SETTLING_MS, duration: REVEAL_FADE_MS } }
    : { fade: { delay: 0, duration: REVEAL_FADE_MS }, room: { delay: REVEAL_FADE_MS, duration: REVEAL_MS } };
}

/**
 * Opens and closes a section in place: the room for it grows or shrinks, so what is under it slides rather than jumps,
 * and the content fades in once the room is open (out before it closes). Closed, nothing is there; while closing it is out of reach of touch and screen
 * readers. Open and at rest it is at its natural height, so it can change size on its own. Instant with Reduce Motion.
 */
export function Reveal({ shown, testID, children }: { shown: boolean; testID?: string; children: ReactNode }) {
  // Kept until the close has played out.
  const [present, setPresent] = useState(shown);
  if (shown && !present) setPresent(true);
  // Open and done opening: the box at its natural height. Otherwise the box is a number of points tall.
  const [settled, setSettled] = useState(shown);
  if (!shown && settled) setSettled(false);
  const [height, setHeight] = useState<number | null>(null);
  const progress = useSharedValue(shown ? 1 : 0);

  const fade = useSharedValue(shown ? 1 : 0);

  useEffect(() => {
    const steps = revealSteps(shown);
    const timing = (step: Step) => ({ duration: step.duration, easing: REVEAL_EASING, reduceMotion: ReduceMotion.System });
    fade.set(withDelay(steps.fade.delay, withTiming(shown ? 1 : 0, timing(steps.fade)), ReduceMotion.System));
    progress.set(
      withDelay(
        steps.room.delay,
        withTiming(shown ? 1 : 0, timing(steps.room), (finished) => {
          if (!finished) return;
          if (shown) scheduleOnRN(setSettled, true);
          else scheduleOnRN(setPresent, false);
        }),
        ReduceMotion.System,
      ),
    );
  }, [shown, progress, fade]);

  const style = useAnimatedStyle(() => {
    if (settled) return { height: 'auto' };
    return { height: roomHeight(progress.get(), height ?? 0, PIXEL_RATIO) };
  }, [settled, height]);
  // At rest it is plainly visible, and depends on `settled` so that this is what its view's props hold too. Without
  // that, the props keep the opacity it was built with (0, when built to open), and a screen redrawn from its props
  // (left for a mission and come back to) would show it invisible, its room still there.
  const contentStyle = useAnimatedStyle(() => (settled ? { opacity: 1 } : { opacity: fade.get() }), [settled]);

  if (!present) return null;
  return (
    <Animated.View
      testID={testID}
      style={[{ overflow: 'hidden' }, style]}
      pointerEvents={shown ? 'auto' : 'none'}
      accessibilityElementsHidden={!shown}
      importantForAccessibility={shown ? 'auto' : 'no-hide-descendants'}>
      <Animated.View
        testID={testID ? `${testID}-content` : undefined}
        // Opening, the content is measured out of the layout, so the growing box can't squeeze it (nor report it as
        // nothing when it starts shut). Open, and while closing, it stays in the layout: as a close starts the box swaps
        // its natural height for points on the UI thread, and content that had left the layout first would leave the
        // box empty, and what is under it jumping, for a frame. A box clips what is in it without squeezing it.
        style={[shown && !settled ? OUT_OF_FLOW : undefined, contentStyle]}
        onLayout={(e) => {
          const next = e.nativeEvent.layout.height;
          // Closing: not measured. The shrinking box may squeeze it, and those sizes would make it close faster than what
          // opens beside it (the screen rising too far, then settling back).
          if (!shown || next <= 0) return;
          // At rest, in the layout: its true height. Opening, out of the layout: only until it has one, since a phone can
          // round the same content a pixel differently out of the layout, which would show as a nudge when it comes to rest.
          if (settled || height === null) setHeight(next);
        }}>
        {children}
      </Animated.View>
    </Animated.View>
  );
}
