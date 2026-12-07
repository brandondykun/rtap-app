import { useEffect, useState } from 'react';
import { Modal, Pressable, ScrollView, Text, useWindowDimensions, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { Icon, type IconName } from '@/components/ui/Icon';
import { useTheme } from '@/theme/ThemeProvider';

/** `confirm`: ask first. The question replaces the list in the same card (iOS can't open a second modal while this one closes). */
export type DevAction = { label: string; icon: IconName; onPress: () => void; confirm?: { title: string; message: string; confirmLabel: string } };

/** Room kept above and below the card, inside the safe areas. */
const SCREEN_ROOM = 24;

/** How long "Hide button" keeps the wrench out of the header, for screenshots. */
export const DEV_BUTTON_HIDE_MS = 10_000;

/**
 * Development builds only (the caller checks `__DEV__`): one small wrench in a header that opens the developer actions
 * in a centered card, styled as ConfirmDialog. Choosing one closes the card, then runs it. The last action, Hide
 * button, blanks the wrench for DEV_BUTTON_HIDE_MS (keeping its space so the header doesn't shift) for screenshots.
 */
// One fixed box for the wrench and the blank left in its place: as tall as the MISSIONS title's line, and centred on its
// own (`self-center`) so it never takes part in the title row's baseline alignment. Hiding it then moves nothing.
const SLOT = 'h-[34px] w-8 self-center';
export function DevMenu({ actions }: { actions: readonly DevAction[] }) {
  const { colors } = useTheme();
  const [open, setOpen] = useState(false);
  const [hidden, setHidden] = useState(false);
  const { height } = useWindowDimensions();
  const insets = useSafeAreaInsets();
  // However many actions, the card fits the screen (landscape is short); the list of actions scrolls inside it.
  const maxHeight = Math.max(0, height - insets.top - insets.bottom - 2 * SCREEN_ROOM);
  /** The action whose question is showing, if any. */
  const [asking, setAsking] = useState<DevAction | null>(null);
  const close = () => {
    setOpen(false);
    setAsking(null);
  };
  const run = (a: DevAction) => {
    close();
    a.onPress();
  };
  useEffect(() => {
    if (!hidden) return;
    const timer = setTimeout(() => setHidden(false), DEV_BUTTON_HIDE_MS);
    return () => clearTimeout(timer);
  }, [hidden]);
  const allActions: readonly DevAction[] = [...actions, { label: 'Hide button', icon: 'eye-off-outline', onPress: () => setHidden(true) }];
  if (hidden) return <View testID="dev-menu-hidden" className={SLOT} />;
  return (
    <>
      <Pressable accessibilityRole="button" accessibilityLabel="Developer menu" onPress={() => setOpen(true)} hitSlop={8} className={`${SLOT} items-center justify-center active:opacity-60`}>
        <Icon name="wrench-outline" size={20} color={colors['text-muted']} />
      </Pressable>
      <Modal visible={open} transparent animationType="fade" onRequestClose={close} supportedOrientations={['portrait', 'landscape']}>
        <View className="flex-1 items-center justify-center px-6">
          {/* pressed-feedback-exempt: the backdrop behind the menu, not a visible control */}
          <Pressable accessibilityLabel="Close developer menu" onPress={close} className="absolute inset-0 bg-surface-chrome" />
          <View testID="dev-menu" accessibilityViewIsModal style={{ maxHeight }} className="w-full max-w-sm gap-3 rounded-2xl border border-border bg-surface-raised p-5">
            {asking?.confirm ? (
              // The question, styled as ConfirmDialog: red confirm, outlined Cancel.
              <>
                <Text accessibilityRole="header" className="text-lg font-bold text-text">
                  {asking.confirm.title}
                </Text>
                <Text className="text-base text-text-muted">{asking.confirm.message}</Text>
                <View className="mt-2 flex-row gap-3">
                  <Pressable accessibilityRole="button" onPress={close} className="flex-1 items-center rounded-xl border border-border bg-surface px-4 py-3 active:opacity-60">
                    <Text className="font-semibold text-text">Cancel</Text>
                  </Pressable>
                  <Pressable
                    accessibilityRole="button"
                    accessibilityLabel={asking.confirm.confirmLabel}
                    onPress={() => run(asking)}
                    className="flex-1 items-center rounded-xl bg-danger-strong px-4 py-3 active:opacity-60">
                    <Text className="font-bold text-text">{asking.confirm.confirmLabel}</Text>
                  </Pressable>
                </View>
              </>
            ) : (
              <>
                <View>
                  <Text accessibilityRole="header" className="text-lg font-bold text-text">
                    Developer
                  </Text>
                  <Text className="text-sm text-text-muted">Development builds only</Text>
                </View>
                <ScrollView testID="dev-menu-actions" style={{ flexGrow: 0, flexShrink: 1 }} contentContainerStyle={{ gap: 12 }}>
                {allActions.map((a) => (
                  <Pressable
                    key={a.label}
                    accessibilityRole="button"
                    accessibilityLabel={a.label}
                    onPress={() => (a.confirm ? setAsking(a) : run(a))}
                    className="h-12 flex-row items-center gap-3 rounded-xl border border-border bg-surface px-4 active:opacity-60">
                    <Icon name={a.icon} size={20} color={colors.text} />
                    <Text className="font-semibold text-text">{a.label}</Text>
                  </Pressable>
                ))}
                </ScrollView>
                <Pressable accessibilityRole="button" accessibilityLabel="Close" onPress={close} className="mt-1 items-center py-2 active:opacity-60">
                  <Text className="font-semibold text-text-muted">Close</Text>
                </Pressable>
              </>
            )}
          </View>
        </View>
      </Modal>
    </>
  );
}
