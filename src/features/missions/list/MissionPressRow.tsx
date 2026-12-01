import type { ReactNode } from 'react';
import { Pressable } from 'react-native';

type Props = {
  name: string;
  onPress: () => void;
  /** Its ⋯ sheet: also on a long press, and a screen reader's "More" action. */
  onMenu?: () => void;
  /** The card's own look. */
  className: string;
  /** Read after the name by screen readers ("Last opened"). */
  hint?: string;
  children: ReactNode;
};

/** A mission card that opens on tap; a long press (or VoiceOver's More) opens its ⋯ sheet, with what else it can do. */
export function MissionPressRow({ name, onPress, onMenu, className, hint, children }: Props) {
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={`Open ${name}`}
      accessibilityHint={hint}
      accessibilityActions={onMenu ? [{ name: 'more', label: 'More' }] : undefined}
      onAccessibilityAction={(e) => {
        if (e.nativeEvent.actionName === 'more') onMenu?.();
      }}
      onPress={onPress}
      onLongPress={onMenu}
      className={`active:opacity-60 ${className}`}>
      {children}
    </Pressable>
  );
}
