import { useRef, type ReactNode } from "react";
import { Pressable, Text, View } from "react-native";
import ReanimatedSwipeable, {
  type SwipeableMethods,
} from "react-native-gesture-handler/ReanimatedSwipeable";

import { Icon } from "@/components/ui/Icon";
import { useTheme } from "@/theme/ThemeProvider";

type Props = {
  name: string;
  onPress: () => void;
  /** Left out: no Edit (a shared mission the user doesn't own). */
  onRename?: () => void;
  /** Left out: no Delete (only the owner deletes). */
  onDelete?: () => void;
  /** A member's mission: Leave in Delete's place. */
  onLeave?: () => void;
  onOpenActions: (row: SwipeableMethods) => void;
  /** Its ⋯ sheet: also on a long press, and a screen reader's "More" action. */
  onMenu?: () => void;
  /** The card's own look. */
  className: string;
  /** Read after the name by screen readers ("Last opened"). */
  hint?: string;
  children: ReactNode;
};

/**
 * A mission card that opens on tap and swipes left for its actions: Edit and Delete, or Leave for a member's mission.
 * With none (a mission being left) it doesn't swipe.
 */
export function MissionSwipeRow({
  name,
  onPress,
  onRename,
  onDelete,
  onLeave,
  onOpenActions,
  onMenu,
  className,
  hint,
  children,
}: Props) {
  const row = useRef<SwipeableMethods>(null);
  const { colors } = useTheme();
  const actions = [
    ...(onRename ? [{ name: "rename", label: "Rename", run: onRename }] : []),
    ...(onDelete ? [{ name: "delete", label: "Delete", run: onDelete }] : []),
    ...(onLeave ? [{ name: "leave", label: "Leave", run: onLeave }] : []),
  ];
  const a11yActions = [...actions, ...(onMenu ? [{ name: "more", label: "More", run: onMenu }] : [])];
  return (
    <ReanimatedSwipeable
      ref={row}
      enabled={actions.length > 0}
      friction={2}
      rightThreshold={40}
      overshootRight={false}
      onSwipeableWillOpen={() => {
        if (row.current) onOpenActions(row.current);
      }}
      renderRightActions={() => (
        <View className="ml-2 flex-row gap-2">
          {onRename ? (
            <Pressable
              accessibilityRole="button"
              accessibilityLabel={`Edit ${name}`}
              onPress={onRename}
              className="w-20 items-center justify-center gap-1 rounded-2xl border border-border bg-surface-raised active:opacity-60"
            >
              <Icon name="pencil-outline" size={20} color={colors.text} />
              <Text className="font-semibold text-text">Edit</Text>
            </Pressable>
          ) : null}
          {onDelete ? (
            <Pressable
              accessibilityRole="button"
              accessibilityLabel={`Delete ${name}`}
              onPress={onDelete}
              className="w-20 items-center justify-center gap-1 rounded-2xl bg-danger active:opacity-60"
            >
              <Icon name="trash-can-outline" size={20} color={colors.text} />
              <Text className="font-bold text-text">Delete</Text>
            </Pressable>
          ) : null}
          {onLeave ? (
            <Pressable
              accessibilityRole="button"
              accessibilityLabel={`Leave ${name}`}
              onPress={onLeave}
              className="w-20 items-center justify-center gap-1 rounded-2xl bg-danger active:opacity-60"
            >
              <Icon name="logout" size={20} color={colors.text} />
              <Text className="font-bold text-text">Leave</Text>
            </Pressable>
          ) : null}
        </View>
      )}
    >
      {/*
        An opaque backing in the screen's color: the card dims as it is pressed (as it is held before a swipe), and
        without it Edit and Delete, laid out behind, would show through it.
      */}
      <View
        testID="mission-card-backing"
        className="rounded-2xl bg-surface-sunken"
      >
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={`Open ${name}`}
          accessibilityHint={hint}
          // Swiping is hard to find with VoiceOver, so the swipe actions are also accessibility actions.
          accessibilityActions={a11yActions.map(({ name: action, label }) => ({ name: action, label }))}
          onAccessibilityAction={(e) => a11yActions.find((a) => a.name === e.nativeEvent.actionName)?.run()}
          onPress={onPress}
          onLongPress={onMenu}
          className={`active:opacity-60 ${className}`}
        >
          {children}
        </Pressable>
      </View>
    </ReanimatedSwipeable>
  );
}
