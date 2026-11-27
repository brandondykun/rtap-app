import { useEffect, useState, type ReactNode } from 'react';
import { ActivityIndicator, Modal, Pressable, Text, useWindowDimensions, View } from 'react-native';
import { Gesture, GestureDetector, GestureHandlerRootView } from 'react-native-gesture-handler';
import Animated, { ReduceMotion, useAnimatedStyle, useSharedValue, withTiming } from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { ConfirmDialog } from '@/components/ui/ConfirmDialog';
import { Icon } from '@/components/ui/Icon';
import { isLandscape } from '@/features/map/layout';
import { useTheme } from '@/theme/ThemeProvider';

import { formatMissionCode } from '../codes';
import { MISSION_CODE_HEADING, MISSION_CODE_HINT, RESET_CODE_CONFIRM, RESET_CODE_HINT, TRY_AGAIN } from '../messages';
import { QrCode } from './QrCode';

type Props = {
  visible: boolean;
  missionName: string;
  /** null while it loads, or when it couldn't load (`error` says why). */
  code: string | null;
  error: string | null;
  busy: boolean;
  onTryAgain: () => void;
  /** Only the owner resets the code. */
  owner: boolean;
  /** Resets the code; the failure message, or null once the new code is in. */
  onReset: () => Promise<string | null>;
  onClose: () => void;
};

const SLIDE_MS = 260;
/** Dragged down this far (points), or flicked down this fast, the sheet closes. */
const CLOSE_DRAG = 100;
const CLOSE_VELOCITY = 800;

/**
 * The mission's QR code, big enough to scan from across a table: a sheet from the bottom in portrait (drag it down or
 * tap outside to close), a card in the middle in landscape. The owner can reset the code from here, after a confirm.
 */
export function MissionCodeSheet(props: Props) {
  const { width, height } = useWindowDimensions();
  const landscape = isLandscape(width, height);
  return (
    <Modal
      visible={props.visible}
      transparent
      animationType={landscape ? 'fade' : 'none'}
      onRequestClose={props.onClose}
      supportedOrientations={['portrait', 'landscape']}
      statusBarTranslucent
      navigationBarTranslucent>
      <GestureHandlerRootView style={{ flex: 1 }}>{landscape ? <CodeCard {...props} /> : <CodeSheet {...props} />}</GestureHandlerRootView>
    </Modal>
  );
}

function CodeSheet(props: Props) {
  const insets = useSafeAreaInsets();
  const { width, height } = useWindowDimensions();
  const offset = useSharedValue(height);
  useEffect(() => {
    offset.set(withTiming(0, { duration: SLIDE_MS, reduceMotion: ReduceMotion.System }));
  }, [offset]);
  const close = () => {
    offset.set(withTiming(height, { duration: SLIDE_MS, reduceMotion: ReduceMotion.System }));
    setTimeout(props.onClose, SLIDE_MS);
  };
  const drag = Gesture.Pan()
    .runOnJS(true)
    .onUpdate((e) => offset.set(Math.max(0, e.translationY)))
    .onEnd((e) => {
      if (e.translationY > CLOSE_DRAG || e.velocityY > CLOSE_VELOCITY) close();
      else offset.set(withTiming(0, { duration: 160, reduceMotion: ReduceMotion.System }));
    });
  const sheetStyle = useAnimatedStyle(() => ({ transform: [{ translateY: offset.get() }] }));
  const backdropStyle = useAnimatedStyle(() => ({ opacity: 1 - Math.min(1, offset.get() / height) }));
  const qr = Math.min(width - 112, 264, height - 440);
  return (
    <View className="flex-1 justify-end">
      <Animated.View style={backdropStyle} className="absolute inset-0 bg-black/60">
        {/* pressed-feedback-exempt: the dimmed backdrop above the sheet, not a visible control */}
        <Pressable testID="mission-code-backdrop" accessibilityLabel="Close mission code" onPress={close} className="flex-1" />
      </Animated.View>
      <GestureDetector gesture={drag}>
        <Animated.View
          testID="mission-code-sheet"
          accessibilityViewIsModal
          style={[{ paddingBottom: insets.bottom + 16, paddingLeft: insets.left + 20, paddingRight: insets.right + 20 }, sheetStyle]}
          className="rounded-t-[28px] border-x border-t border-border bg-surface pt-2">
          <View className="items-center pb-3">
            <View className="h-[5px] w-10 rounded-full bg-border" />
          </View>
          <View className="gap-5">
            <Title name={props.missionName} onClose={close} />
            <View className="items-center">
              <CodeBox code={props.code} error={props.error} size={qr} />
            </View>
            <Prompt {...props} center />
            {props.owner ? (
              <View className="flex-row items-center gap-4 border-t border-border-subtle pt-4">
                <Text className="flex-1 text-base leading-6 text-text-muted">{RESET_CODE_HINT}</Text>
                <ResetButton {...props} />
              </View>
            ) : null}
          </View>
        </Animated.View>
      </GestureDetector>
    </View>
  );
}

function CodeCard(props: Props) {
  const insets = useSafeAreaInsets();
  const { height } = useWindowDimensions();
  const qr = Math.min(height - insets.top - insets.bottom - 100, 306);
  return (
    <View className="flex-1 items-center justify-center px-6">
      {/* pressed-feedback-exempt: the dimmed backdrop around the card, not a visible control */}
      <Pressable testID="mission-code-backdrop" accessibilityLabel="Close mission code" onPress={props.onClose} className="absolute inset-0 bg-black/60" />
      <View testID="mission-code-sheet" accessibilityViewIsModal className="w-full max-w-[640px] flex-row gap-5 rounded-[28px] border border-border bg-surface p-5">
        <CodeBox code={props.code} error={props.error} size={qr} />
        <View className="flex-1 justify-between gap-4">
          <View className="gap-5">
            <Title name={props.missionName} onClose={props.onClose} />
            <Prompt {...props} />
          </View>
          {props.owner ? (
            <View className="items-start gap-3 border-t border-border-subtle pt-4">
              <Text className="text-base leading-6 text-text-muted">{RESET_CODE_HINT}</Text>
              <ResetButton {...props} />
            </View>
          ) : null}
        </View>
      </View>
    </View>
  );
}

/** The mission's name over "Mission code", and Close. */
function Title({ name, onClose }: { name: string; onClose: () => void }) {
  const { colors } = useTheme();
  return (
    <View className="flex-row items-start gap-3">
      <View className="flex-1">
        <Text numberOfLines={1} className="font-mono-bold text-[11px] uppercase tracking-[3px] text-text-muted">
          {name}
        </Text>
        <Text accessibilityRole="header" className="text-[28px] font-bold leading-[34px] text-text">
          Mission code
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

/** The code on a white tile; a spinner while it loads, a crossed-out code when it couldn't. */
function CodeBox({ code, error, size }: { code: string | null; error: string | null; size: number }) {
  const { colors } = useTheme();
  let inner: ReactNode;
  if (code) inner = <QrCode testID="team-qr" value={formatMissionCode(code)} size={size - 24} label="Mission code" />;
  else if (error)
    inner = (
      <View testID="team-code-failed" accessible accessibilityLabel="Mission code didn't load">
        <Icon name="qrcode-remove" size={56} color={colors['text-muted']} />
      </View>
    );
  else inner = <ActivityIndicator testID="team-code-loading" color={colors['text-muted']} />;
  return (
    <View style={{ width: size, height: size }} className={`items-center justify-center rounded-[20px] ${code ? 'bg-qr-background' : 'border border-border bg-surface-sunken'}`}>
      {inner}
    </View>
  );
}

/** What to do with the code; when it couldn't load, why and Try again instead of the brightness hint. */
function Prompt({ error, busy, onTryAgain, code, center = false }: Props & { center?: boolean }) {
  const align = center ? 'text-center' : '';
  return (
    <View className={`gap-1 ${center ? 'items-center' : ''}`}>
      <Text className={`text-xl font-bold text-text ${align}`}>{MISSION_CODE_HEADING}</Text>
      {error && !code ? (
        <View className={`gap-3 pt-1 ${center ? 'items-center' : 'items-start'}`}>
          <Text className={`text-base text-danger ${align}`}>{error}</Text>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={TRY_AGAIN}
            accessibilityState={{ disabled: busy }}
            disabled={busy}
            onPress={onTryAgain}
            className="h-11 items-center justify-center rounded-xl border border-border bg-surface-raised px-4 active:opacity-60">
            <Text className="text-base font-semibold text-text">{TRY_AGAIN}</Text>
          </Pressable>
        </View>
      ) : (
        <Text className={`text-base leading-6 text-text-muted ${align}`}>{MISSION_CODE_HINT}</Text>
      )}
    </View>
  );
}

/** Reset code, after the confirm; a refused reset says why in the confirm, which stays open. */
function ResetButton({ code, onReset }: Props) {
  const { colors } = useTheme();
  const [confirming, setConfirming] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const run = async () => {
    const failed = await onReset();
    if (failed) return setError(failed);
    setConfirming(false);
  };
  return (
    <>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel="Reset code"
        accessibilityState={{ disabled: !code }}
        disabled={!code}
        onPress={() => {
          setError(null);
          setConfirming(true);
        }}
        className={`h-12 flex-row items-center gap-2 rounded-xl border border-border bg-surface-raised px-4 active:opacity-60 ${code ? '' : 'opacity-50'}`}>
        <Icon name="refresh" size={22} color={colors.text} />
        <Text className="text-base font-bold text-text">Reset code</Text>
      </Pressable>
      <ConfirmDialog
        visible={confirming}
        title="Reset code"
        message={RESET_CODE_CONFIRM}
        confirmLabel="Reset"
        error={error}
        onConfirm={() => void run()}
        onCancel={() => setConfirming(false)}
      />
    </>
  );
}
