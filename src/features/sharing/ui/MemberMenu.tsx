import { useEffect, useRef, useState } from 'react';
import { Modal, Pressable, Text, useWindowDimensions, View } from 'react-native';

import { Icon } from '@/components/ui/Icon';
import { useTheme } from '@/theme/ThemeProvider';

type Anchor = { x: number; y: number; width: number; height: number };

const MENU_WIDTH = 230;
const GAP = 8;
const POPOVER_SHADOW = '0px 10px 24px rgba(0, 0, 0, 0.55)';

/**
 * A member's ⋯ (the owner's, on anyone else): a menu under it with Remove (they keep a copy) and Force remove (deleted
 * from their phone). The menu floats over the screen in a Modal, its right edge under the ⋯; a tap outside closes it.
 */
export function MemberMenu({ who, onRemove, onForceRemove }: { who: string; onRemove: () => void; onForceRemove: () => void }) {
  const { colors } = useTheme();
  const [open, setOpen] = useState(false);
  const [anchor, setAnchor] = useState<Anchor | null>(null);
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
    setOpen(true);
    trigger.current?.measureInWindow((x, y, w, h) => setAnchor({ x, y, width: w, height: h }));
  };
  const choose = (action: () => void) => {
    setOpen(false);
    action();
  };
  const left = anchor ? Math.max(8, anchor.x + anchor.width - MENU_WIDTH) : 0;

  return (
    <>
      <View ref={trigger} collapsable={false}>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={`More for ${who}`}
          accessibilityState={{ expanded: open }}
          onPress={open ? () => setOpen(false) : show}
          className={`h-11 w-11 items-center justify-center rounded-xl border active:opacity-60 ${open ? 'border-accent bg-accent-wash' : 'border-transparent'}`}>
          <Icon name="dots-horizontal" size={24} color={open ? colors.accent : colors.text} />
        </Pressable>
      </View>
      <Modal visible={open} transparent animationType="fade" onRequestClose={() => setOpen(false)} supportedOrientations={['portrait', 'landscape']} statusBarTranslucent navigationBarTranslucent>
        {/* pressed-feedback-exempt: the clear backdrop around the menu, not a visible control */}
        <Pressable testID="member-menu-backdrop" accessibilityLabel="Close menu" onPress={() => setOpen(false)} className="absolute inset-0" />
        {/* Hidden until the ⋯ has been measured, so it never shows in the wrong place. */}
        {open ? (
          <View
            testID="member-menu"
            accessibilityViewIsModal
            style={{ position: 'absolute', left, top: anchor ? anchor.y + anchor.height + GAP : 0, width: MENU_WIDTH, opacity: anchor ? 1 : 0, boxShadow: POPOVER_SHADOW }}
            className="overflow-hidden rounded-2xl border border-border bg-surface px-3">
            <Pressable accessibilityRole="button" accessibilityLabel={`Remove ${who}`} onPress={() => choose(onRemove)} className="h-14 flex-row items-center gap-4 px-2 active:opacity-60">
              <Icon name="account-remove-outline" size={22} color={colors.text} />
              <Text className="text-lg font-semibold text-text">Remove</Text>
            </Pressable>
            <View className="h-px bg-border-subtle" />
            <Pressable accessibilityRole="button" accessibilityLabel={`Force remove ${who}`} onPress={() => choose(onForceRemove)} className="h-14 flex-row items-center gap-4 px-2 active:opacity-60">
              <Icon name="delete-outline" size={22} color={colors.danger} />
              <Text className="text-lg font-semibold text-danger">Force remove</Text>
            </Pressable>
          </View>
        ) : null}
      </Modal>
    </>
  );
}
