import { useEffect, type ReactNode } from 'react';
import { Modal, Pressable, Text, useWindowDimensions, View } from 'react-native';
import { Gesture, GestureDetector, GestureHandlerRootView } from 'react-native-gesture-handler';
import { useReanimatedKeyboardAnimation } from 'react-native-keyboard-controller';
import Animated, { ReduceMotion, useAnimatedStyle, useSharedValue, withTiming } from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { Icon } from '@/components/ui/Icon';
import { isLandscape } from '@/features/map/layout';
import { useTheme } from '@/theme/ThemeProvider';

const SLIDE_MS = 260;
/** Dragged down this far (points), or flicked down this fast, the sheet closes. */
const CLOSE_DRAG = 100;
const CLOSE_VELOCITY = 800;

type Props = {
  visible: boolean;
  onClose: () => void;
  /** Names its test IDs: `<id>-sheet`, `<id>-backdrop`. */
  id: string;
  /** Landscape: the card in the middle, or at the top (clear of the keyboard, for a field). */
  landscapeAt?: 'center' | 'top';
  /** The content; `close` slides the sheet away first, so use it rather than `onClose`. */
  children: (close: () => void, landscape: boolean) => ReactNode;
};

/**
 * A Team popup: a sheet from the bottom in portrait (it rides up on the keyboard; drag it down or tap above it to close),
 * a card in landscape. Over a dimmed backdrop, in a Modal.
 */
export function TeamSheet({ visible, onClose, id, landscapeAt = 'center', children }: Props) {
  const { width, height } = useWindowDimensions();
  const landscape = isLandscape(width, height);
  return (
    <Modal
      visible={visible}
      transparent
      animationType={landscape ? 'fade' : 'none'}
      onRequestClose={onClose}
      supportedOrientations={['portrait', 'landscape']}
      statusBarTranslucent
      navigationBarTranslucent>
      <GestureHandlerRootView style={{ flex: 1 }}>
        {landscape ? (
          <Card id={id} at={landscapeAt} onClose={onClose}>
            {children(onClose, true)}
          </Card>
        ) : (
          <Sheet id={id} onClose={onClose}>
            {(close) => children(close, false)}
          </Sheet>
        )}
      </GestureHandlerRootView>
    </Modal>
  );
}

function Sheet({ id, onClose, children }: { id: string; onClose: () => void; children: (close: () => void) => ReactNode }) {
  const insets = useSafeAreaInsets();
  const { height } = useWindowDimensions();
  const offset = useSharedValue(height);
  // The keyboard's height (negative while it's up): the sheet sits on top of it.
  const keyboard = useReanimatedKeyboardAnimation();
  useEffect(() => {
    offset.set(withTiming(0, { duration: SLIDE_MS, reduceMotion: ReduceMotion.System }));
  }, [offset]);
  const close = () => {
    offset.set(withTiming(height, { duration: SLIDE_MS, reduceMotion: ReduceMotion.System }));
    setTimeout(onClose, SLIDE_MS);
  };
  const drag = Gesture.Pan()
    .runOnJS(true)
    .onUpdate((e) => offset.set(Math.max(0, e.translationY)))
    .onEnd((e) => {
      if (e.translationY > CLOSE_DRAG || e.velocityY > CLOSE_VELOCITY) close();
      else offset.set(withTiming(0, { duration: 160, reduceMotion: ReduceMotion.System }));
    });
  const sheetStyle = useAnimatedStyle(() => ({ transform: [{ translateY: offset.get() + keyboard.height.get() }] }));
  const backdropStyle = useAnimatedStyle(() => ({ opacity: 1 - Math.min(1, offset.get() / height) }));
  return (
    <View className="flex-1 justify-end">
      <Animated.View style={backdropStyle} className="absolute inset-0 bg-black/60">
        {/* pressed-feedback-exempt: the dimmed backdrop above the sheet, not a visible control */}
        <Pressable testID={`${id}-backdrop`} accessibilityLabel="Close" onPress={close} className="flex-1" />
      </Animated.View>
      <GestureDetector gesture={drag}>
        <Animated.View
          testID={`${id}-sheet`}
          accessibilityViewIsModal
          style={[{ paddingBottom: insets.bottom + 16, paddingLeft: insets.left + 20, paddingRight: insets.right + 20 }, sheetStyle]}
          className="rounded-t-[28px] border-x border-t border-border bg-surface pt-2">
          <View className="items-center pb-3">
            <View className="h-[5px] w-10 rounded-full bg-border" />
          </View>
          {children(close)}
        </Animated.View>
      </GestureDetector>
    </View>
  );
}

function Card({ id, at, onClose, children }: { id: string; at: 'center' | 'top'; onClose: () => void; children: ReactNode }) {
  const insets = useSafeAreaInsets();
  return (
    <View className={`flex-1 items-center px-6 ${at === 'top' ? 'justify-start' : 'justify-center'}`} style={at === 'top' ? { paddingTop: insets.top + 10 } : undefined}>
      {/* pressed-feedback-exempt: the dimmed backdrop around the card, not a visible control */}
      <Pressable testID={`${id}-backdrop`} accessibilityLabel="Close" onPress={onClose} className="absolute inset-0 bg-black/60" />
      <View testID={`${id}-sheet`} accessibilityViewIsModal className="w-full max-w-[640px] rounded-[28px] border border-border bg-surface p-5">
        {children}
      </View>
    </View>
  );
}

/** A popup's title: a small mono label (the mission's name) over the title, and Close. */
export function SheetTitle({ label, title, onClose }: { label: string; title: string; onClose: () => void }) {
  const { colors } = useTheme();
  return (
    <View className="flex-row items-start gap-3">
      <View className="flex-1">
        <Text numberOfLines={1} className="font-mono-bold text-[11px] uppercase tracking-[3px] text-text-muted">
          {label}
        </Text>
        <Text accessibilityRole="header" className="text-[28px] font-bold leading-[34px] text-text">
          {title}
        </Text>
      </View>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel="Close"
        onPress={onClose}
        className="h-11 w-11 items-center justify-center rounded-xl border border-border bg-surface-sunken active:opacity-60">
        <Icon name="close" size={22} color={colors.text} />
      </Pressable>
    </View>
  );
}
