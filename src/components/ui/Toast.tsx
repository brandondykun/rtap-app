import { useEffect, useRef, useState } from 'react';
import { Pressable, Text, View } from 'react-native';
import { Gesture, GestureDetector } from 'react-native-gesture-handler';
import Animated, { cancelAnimation, Easing, useAnimatedStyle, useReducedMotion, useSharedValue, withSpring, withTiming } from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { scheduleOnRN } from 'react-native-worklets';

import { EDGE } from '@/features/map/layout';
import { useToast } from '@/stores/toast';
import { useTheme } from '@/theme/ThemeProvider';

import { glassHalo } from './glass';
import { createCountdown } from './countdown';
import { Icon } from './Icon';

/**
 * Extra time for a toast that was already waiting when this one appeared (raised while another screen was on top): it
 * turns up as this screen slides back in, and the slide shouldn't eat into the time to read it.
 */
export const ARRIVAL_SETTLE_MS = 500;
/** Sliding in from above, and back out. */
const TOAST_ENTER_MS = 300;
export const TOAST_EXIT_MS = 220;
/** A swipe up this far (points), or this fast (points a second), closes it; anything less springs it back. */
export const TOAST_SWIPE_DISTANCE = 30;
export const TOAST_SWIPE_VELOCITY = 500;
/** Across the screen in portrait. In landscape as wide as its text, but no narrower or wider than these (it wraps then). */
export const TOAST_MAX_WIDTH = 444;
export const TOAST_MIN_WIDTH = 240;
/** Lifts it off whatever is under it (map or panel). */
const TOAST_SHADOW = '0px 2px 8px rgba(0, 0, 0, 0.45)';
const EASE_OUT = Easing.bezier(0.23, 1, 0.32, 1);
/** How far above its place it starts before it has been measured: taller than any toast. */
const OFFSTAGE_GUESS = 140;
/** And a little more, so its shadow is out of sight too. */
const OFFSTAGE_MARGIN = 16;
/** Pulling it down gives way only a little: down is not a way to close it. */
const DOWN_GIVE = 0.15;

/** Average mode's orange edge down the notice's left side. */
const AVERAGE_EDGE = 3;

type ToastValue = NonNullable<ReturnType<typeof useToast.getState>['toast']>;

/**
 * One short message at the top of the screen (command failures, confirmations): sky blue for info, dark red for an
 * error. It slides down from the top, counts down along its bottom edge, and slides back up when the time is up or it
 * is swiped up; a finger on it holds the countdown. A sticky one has ✕ and no countdown. Average mode's notice has its
 * own look (AverageNotice). Mounted by the map and the missions list, each only while it is the screen on top, so one
 * shows at a time, and by the Terms gate over them; unmounting drops the toast it was showing.
 */
export function Toast({ top, landscape }: { top: number; landscape: boolean }) {
  const toast = useToast((s) => s.toast);
  const hide = useToast((s) => s.hide);

  // A toast belongs to the screen that showed it: when that screen goes (or another opens over it, which unmounts its
  // Toast), the toast goes too, rather than waiting in the store to turn up later on some other screen.
  const shown = useRef<number | null>(null);
  useEffect(() => {
    shown.current = toast?.id ?? null;
  }, [toast]);
  useEffect(
    () => () => {
      if (shown.current !== null) useToast.getState().hide(shown.current);
    },
    [],
  );

  // The toast in the store when this mounted, if any: it gets ARRIVAL_SETTLE_MS more.
  const [arrived] = useState(() => useToast.getState().toast?.id ?? null);

  // Average mode's notice keeps its plain timer (it is normally sticky; the dev menu's example is not).
  useEffect(() => {
    if (!toast || toast.sticky || toast.kind !== 'average') return;
    const timer = setTimeout(() => hide(toast.id), toast.durationMs);
    return () => clearTimeout(timer);
  }, [toast, hide]);

  if (!toast) return null;
  if (toast.kind === 'average') return <AverageNotice top={top} landscape={landscape} title={toast.title ?? ''} message={toast.message} onClose={() => hide(toast.id)} />;
  // Keyed by the toast: a new one replaces the old and slides in afresh.
  return <ToastCard key={toast.id} toast={toast} top={top} landscape={landscape} settleMs={toast.id === arrived ? ARRIVAL_SETTLE_MS : 0} onGone={() => hide(toast.id)} />;
}

function ToastCard({ toast, top, landscape, settleMs, onGone }: { toast: ToastValue; top: number; landscape: boolean; settleMs: number; onGone: () => void }) {
  const { colors } = useTheme();
  const reduced = useReducedMotion();
  const error = toast.kind === 'error';

  const y = useSharedValue(reduced ? 0 : -(top + OFFSTAGE_GUESS + OFFSTAGE_MARGIN));
  const shownOpacity = useSharedValue(reduced ? 0 : 1);
  /** The countdown bar: 1 full, 0 out of time. */
  const progress = useSharedValue(1);

  // The card's life, made once: it slides in, counts down (held while a finger is on it), and slides out when the time
  // is up, it is swiped up, or Dismiss is chosen.
  const [life] = useState(() => {
    let leaving = false;
    let exitTimer: ReturnType<typeof setTimeout> | null = null;
    // Out of sight: above the screen by its distance from the top and its height (measured; until then, a generous guess).
    let height = OFFSTAGE_GUESS;
    const offstage = () => -(top + height + OFFSTAGE_MARGIN);
    const leave = () => {
      if (leaving) return;
      leaving = true;
      countdown.stop();
      cancelAnimation(progress);
      if (reduced) shownOpacity.set(withTiming(0, { duration: TOAST_EXIT_MS }));
      else y.set(withTiming(offstage(), { duration: TOAST_EXIT_MS, easing: EASE_OUT }));
      exitTimer = setTimeout(onGone, TOAST_EXIT_MS);
    };
    const countdown = createCountdown(toast.durationMs, leave);
    return {
      leave,
      measured: (h: number) => {
        height = h;
      },
      /** Runs the countdown (and its bar) from where it is. */
      run: () => {
        if (toast.sticky || leaving) return;
        countdown.run();
        progress.set(withTiming(0, { duration: countdown.remaining(), easing: Easing.linear }));
      },
      /** Holds the countdown while a finger is on it. */
      hold: () => {
        countdown.hold();
        cancelAnimation(progress);
      },
      springBack: () => {
        if (!leaving) y.set(withSpring(0, { duration: 400, dampingRatio: 0.8 }));
      },
      dispose: () => {
        countdown.stop();
        if (exitTimer) clearTimeout(exitTimer);
      },
    };
  });

  // Slides in at once; counts down after the settle if it arrived with its screen.
  useEffect(() => {
    if (reduced) shownOpacity.set(withTiming(1, { duration: TOAST_ENTER_MS }));
    else y.set(withTiming(0, { duration: TOAST_ENTER_MS, easing: EASE_OUT }));
    const settle = setTimeout(life.run, settleMs);
    return () => {
      clearTimeout(settle);
      life.dispose();
    };
    // Once, for this toast (the card is keyed by it).
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Plain functions for the gesture's worklets to call back on the JS side.
  const { hold, leave, run, springBack } = life;
  const swipe = Gesture.Pan()
    .withTestId('toast-swipe')
    .activeOffsetY([-8, 8])
    .failOffsetX([-24, 24])
    .onBegin(() => {
      scheduleOnRN(hold);
    })
    .onUpdate((e) => {
      y.set(e.translationY < 0 ? e.translationY : e.translationY * DOWN_GIVE);
    })
    .onEnd((e) => {
      if (e.translationY < -TOAST_SWIPE_DISTANCE || e.velocityY < -TOAST_SWIPE_VELOCITY) scheduleOnRN(leave);
      else scheduleOnRN(springBack);
    })
    .onFinalize(() => {
      scheduleOnRN(run);
    });

  const cardStyle = useAnimatedStyle(() => ({ opacity: shownOpacity.get(), transform: [{ translateY: y.get() }] }));
  const barStyle = useAnimatedStyle(() => ({ width: `${progress.get() * 100}%` }));

  const iconColor = error ? colors['toast-error-icon'] : colors['toast-info-icon'];
  return (
    <View testID="toast" pointerEvents="box-none" className="absolute left-0 right-0 items-center px-3" style={{ top }}>
      <GestureDetector gesture={swipe}>
        <Animated.View
          // Read as one alert, named by its message and second line (iOS shows UI tests only this name, not the text
          // inside); Dismiss is an action on it (✕ on a sticky one too).
          accessible
          accessibilityRole="alert"
          accessibilityLabel={toast.detail ? `${toast.message} ${toast.detail}` : toast.message}
          accessibilityActions={[{ name: 'escape' }, { name: 'activate', label: 'Dismiss' }]}
          onAccessibilityAction={life.leave}
          onLayout={(e) => life.measured(e.nativeEvent.layout.height)}
          style={[landscape ? { minWidth: TOAST_MIN_WIDTH, maxWidth: TOAST_MAX_WIDTH } : { width: '100%', maxWidth: TOAST_MAX_WIDTH }, { boxShadow: TOAST_SHADOW }, cardStyle]}
          // Info: deep sky blue edged in sky. Error: dark red edged in red.
          className={`overflow-hidden rounded-[14px] border ${error ? 'border-danger bg-danger-subtle' : 'border-toast-info-border bg-toast-info'}`}>
          <View className="flex-row items-center gap-3 px-[11px] py-[10px]">
            <View testID="toast-icon-tile" className={`h-[34px] w-[34px] items-center justify-center rounded-lg ${error ? 'bg-toast-error-tile' : 'bg-toast-info-tile'}`}>
              <Icon name={error ? 'alert-circle-outline' : 'information-outline'} size={20} color={iconColor} />
            </View>
            <View className="shrink grow">
              <Message toast={toast} className={`text-[15px] ${error ? 'font-bold text-on-danger-subtle' : 'font-semibold text-toast-info-text'}`} />
              {toast.detail ? <Text className={`text-[13px] ${error ? 'text-toast-error-detail' : 'text-toast-info-text opacity-80'}`}>{toast.detail}</Text> : null}
            </View>
            {toast.sticky ? (
              <Pressable accessibilityRole="button" accessibilityLabel="Dismiss" onPress={life.leave} hitSlop={8} className="active:opacity-60">
                <Icon name="close" size={18} color={iconColor} />
              </Pressable>
            ) : null}
          </View>
          {toast.sticky ? null : (
            // The countdown along the bottom edge: it empties toward the left as the time runs out.
            <View testID="toast-countdown" className={`absolute bottom-0 left-[14px] right-[14px] h-[2px] ${error ? 'bg-toast-error-track' : 'bg-toast-info-track'}`}>
              <Animated.View style={barStyle} className={`h-full ${error ? 'bg-toast-error-bar' : 'bg-toast-info-icon'}`} />
            </View>
          )}
        </Animated.View>
      </GestureDetector>
    </View>
  );
}

/** The message, with its emphasised part (a callsign) in bold mono. */
function Message({ toast, className }: { toast: ToastValue; className: string }) {
  const at = toast.emphasis ? toast.message.indexOf(toast.emphasis) : -1;
  if (!toast.emphasis || at < 0) return <Text className={className}>{toast.message}</Text>;
  return (
    <Text className={className}>
      {toast.message.slice(0, at)}
      <Text className="font-mono-bold">{toast.emphasis}</Text>
      {toast.message.slice(at + toast.emphasis.length)}
    </Text>
  );
}

/**
 * Average mode's notice (hold still): a glass card like the toolbar above it, edged in Average mode's orange, with a
 * phone-vibrating icon, an orange title as on the AVERAGE MODE line, the message, and ✕ past a hairline. Portrait: the
 * title over the message, across the screen like the toolbar. Landscape: one line, the message after a dot.
 */
function AverageNotice({ top, landscape, title, message, onClose }: { top: number; landscape: boolean; title: string; message: string; onClose: () => void }) {
  const { colors } = useTheme();
  const insets = useSafeAreaInsets();
  const halo = glassHalo(colors);
  const heading = (
    <Text style={[halo, { color: colors.averaged }]} className="font-mono-bold text-xs tracking-wide">
      {title}
    </Text>
  );
  return (
    <View pointerEvents="box-none" className="absolute left-0 right-0 items-center" style={{ top }}>
      <View
        testID="toast-average"
        accessibilityRole="alert"
        style={{
          borderLeftWidth: AVERAGE_EDGE,
          borderLeftColor: colors.averaged,
          marginLeft: insets.left + EDGE,
          marginRight: insets.right + EDGE,
        }}
        className={`flex-row items-center gap-3 rounded-2xl bg-surface-glass py-2.5 pl-4 pr-2 ${landscape ? '' : 'self-stretch'}`}>
        <Icon name="vibrate" size={22} color={colors.averaged} style={halo} />
        {landscape ? (
          <Text numberOfLines={1} style={halo} className="shrink text-sm text-text">
            {heading}
            {` · ${message.charAt(0).toLowerCase()}${message.slice(1)}`}
          </Text>
        ) : (
          <View className="shrink">
            {heading}
            <Text style={halo} className="text-sm text-text">
              {message}
            </Text>
          </View>
        )}
        <View testID="toast-average-divider" className="ml-auto h-7 w-px bg-divider" />
        <Pressable accessibilityRole="button" accessibilityLabel="Dismiss" onPress={onClose} hitSlop={8} className="active:opacity-60 h-9 w-9 items-center justify-center">
          <Icon name="close" size={20} color={colors.text} style={halo} />
        </Pressable>
      </View>
    </View>
  );
}
