import { createContext, useContext, useEffect } from 'react';
import type { LayoutChangeEvent, NativeScrollEvent, NativeSyntheticEvent, View } from 'react-native';

import type { MenuHeaderProps } from './MenuHeader';

/** Set by the Panel: a menu's header is drawn there, pinned above the scrolling content. Null outside a Panel. */
export const PanelHeaderSlot = createContext<((header: MenuHeaderProps | null) => void) | null>(null);

export type PanelScroll = {
  /** Scrolls the content to the end (a field at the bottom of a menu bringing itself into view). */
  scrollToEnd: () => void;
  /** Jumps back to the top (a menu swapping a long form for a short view). */
  scrollToTop: () => void;
  /**
   * While `field` has the keyboard, the panel brings `anchor` to its top instead of the field (a dropdown's search box
   * keeps the dropdown above it in view). Returns the undo.
   */
  anchorFocus: (field: object, anchor: View) => () => void;
  /** Brings the focused field to the panel's top, as when the keyboard opens (for when no keyboard shows: a hardware one). */
  scrollFocusedToTop: () => void;
};

/** Set by the Panel. Null outside a Panel. */
export const PanelScrollContext = createContext<PanelScroll | null>(null);

/** What the panel scrolls: its own scroll view, or the list of a menu that scrolls itself. */
export type PanelScrollable = {
  scrollTo: (to: { y: number; animated: boolean }) => void;
  scrollToEnd: (options: { animated: boolean }) => void;
};

/**
 * For a menu that scrolls itself (a long, virtualized list; `ownScroll` in its definition): what the panel's own scroll
 * view would do, for the menu to put on its list — measuring for the sheet height, the header hairline and the scroll
 * memory, keyboard handling and padding, and `ref` so the panel can scroll it. Null outside such a menu.
 */
export type PanelScroller = {
  testID: string;
  ref: (scrollable: PanelScrollable | null) => void;
  onLayout: (e: LayoutChangeEvent) => void;
  onContentSizeChange: (width: number, height: number) => void;
  onScroll: (e: NativeSyntheticEvent<NativeScrollEvent>) => void;
  onScrollEndDrag: (e: NativeSyntheticEvent<NativeScrollEvent>) => void;
  onMomentumScrollEnd: (e: NativeSyntheticEvent<NativeScrollEvent>) => void;
  scrollEventThrottle: number;
  keyboardShouldPersistTaps: 'handled';
  automaticallyAdjustKeyboardInsets: boolean;
  contentContainerStyle: { paddingBottom: number; paddingTop: number };
};

export const PanelScrollerContext = createContext<PanelScroller | null>(null);

/** Set by the Panel for a menu that holds its opening (`holdUntilReady`): says the menu is ready. Null otherwise. */
export const PanelReadyContext = createContext<(() => void) | null>(null);

/**
 * For a menu whose definition has `holdUntilReady`: the panel stays closed until `ready` (its first data loaded and drawn),
 * then opens once, so nothing is built while it moves. A no-op outside a Panel.
 */
export function usePanelReady(ready: boolean): void {
  const release = useContext(PanelReadyContext);
  useEffect(() => {
    if (ready) release?.();
  }, [ready, release]);
}
