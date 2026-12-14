import { useEffect, useRef, useState } from 'react';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Modal, Pressable, Text, useWindowDimensions, View } from 'react-native';

import { Icon, type IconName } from '@/components/ui/Icon';
import { useTheme } from '@/theme/ThemeProvider';

type Anchor = { x: number; y: number; width: number; height: number };

const MENU_WIDTH = 230;
const GAP = 8;
const POPOVER_SHADOW = '0px 10px 24px rgba(0, 0, 0, 0.55)';

/**
 * The menu's top, in window points: under the ⋯ when it fits above the bottom bars, else over it (a row near the bottom
 * of the list); failing both, as low as it can go and stay on screen. `window`: its height and the bars' insets.
 */
export function menuTop(anchor: Anchor, menuHeight: number, window: { height: number; top: number; bottom: number }): number {
  const floor = window.height - window.bottom - GAP;
  const below = anchor.y + anchor.height + GAP;
  if (below + menuHeight <= floor) return below;
  const above = anchor.y - GAP - menuHeight;
  if (above >= window.top + GAP) return above;
  return Math.max(window.top + GAP, floor - menuHeight);
}

/** One choice in a member's menu: what it says, its spoken label, its icon, and red for a destructive one. */
export type MemberMenuItem = { text: string; label: string; icon: IconName; danger?: boolean; onPress: () => void };

/**
 * A member's ⋯: a menu under it (the owner's Remove and Force remove on a teammate's row). The
 * menu floats over the screen in a Modal, its right edge under the ⋯, below it or, near the bottom of the screen, above
 * it (menuTop); a tap outside closes it.
 */
export function MemberMenu({ who, items }: { who: string; items: MemberMenuItem[] }) {
  const { colors } = useTheme();
  const [open, setOpen] = useState(false);
  const [anchor, setAnchor] = useState<Anchor | null>(null);
  // The menu's own height, once laid out: where it opens depends on it.
  const [menuHeight, setMenuHeight] = useState<number | null>(null);
  const insets = useSafeAreaInsets();
  const trigger = useRef<View>(null);

  // Rotation moves the ⋯: close rather than float in the wrong place.
  const { width, height } = useWindowDimensions();
  const dims = useRef({ width, height });
  useEffect(() => {
    if (dims.current.width === width && dims.current.height === height) return;
    dims.current = { width, height };
    setOpen(false);
  }, [width, height]);

  const show = () => {
    setAnchor(null);
    setMenuHeight(null);
    setOpen(true);
    trigger.current?.measureInWindow((x, y, w, h) => setAnchor({ x, y, width: w, height: h }));
  };
  const choose = (action: () => void) => {
    setOpen(false);
    action();
  };
  const left = anchor ? Math.max(8, anchor.x + anchor.width - MENU_WIDTH) : 0;
  const placed = anchor !== null && menuHeight !== null;
  const top = placed ? menuTop(anchor, menuHeight, { height, top: insets.top, bottom: insets.bottom }) : 0;

  return (
    <>
      <View ref={trigger} collapsable={false}>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={`More for ${who}`}
          accessibilityState={{ expanded: open }}
          onPress={open ? () => setOpen(false) : show}
          className={`h-11 w-11 items-center justify-center rounded-xl border active:opacity-60 ${open ? 'border-accent bg-accent-selected' : 'border-transparent'}`}>
          <Icon name="dots-horizontal" size={24} color={open ? colors.accent : colors.text} />
        </Pressable>
      </View>
      <Modal visible={open} transparent animationType="fade" onRequestClose={() => setOpen(false)} supportedOrientations={['portrait', 'landscape']} statusBarTranslucent navigationBarTranslucent>
        {/* pressed-feedback-exempt: the clear backdrop around the menu, not a visible control */}
        <Pressable testID="member-menu-backdrop" accessibilityLabel="Close menu" onPress={() => setOpen(false)} className="absolute inset-0" />
        {/* Hidden until the ⋯ and the menu have been measured, so it never shows in the wrong place. */}
        {open ? (
          <View
            testID="member-menu"
            accessibilityViewIsModal
            onLayout={(e) => setMenuHeight(e.nativeEvent.layout.height)}
            style={{ position: 'absolute', left, top, width: MENU_WIDTH, opacity: placed ? 1 : 0, boxShadow: POPOVER_SHADOW }}
            className="overflow-hidden rounded-2xl border border-border bg-surface px-3">
            {items.map((item, n) => (
              <View key={item.label}>
                {n > 0 ? <View className="h-px bg-border-subtle" /> : null}
                <Pressable accessibilityRole="button" accessibilityLabel={item.label} onPress={() => choose(item.onPress)} className="h-14 flex-row items-center gap-4 px-2 active:opacity-60">
                  <Icon name={item.icon} size={22} color={item.danger ? colors.danger : colors.text} />
                  <Text className={`text-lg font-semibold ${item.danger ? 'text-danger' : 'text-text'}`}>{item.text}</Text>
                </Pressable>
              </View>
            ))}
          </View>
        ) : null}
      </Modal>
    </>
  );
}
