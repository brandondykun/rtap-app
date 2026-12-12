import { createContext, useContext, useEffect, type ReactNode } from 'react';
import type { LayoutChangeEvent, NativeScrollEvent, NativeSyntheticEvent } from 'react-native';

import type { MenuHeaderProps } from './MenuHeader';

/** Set by the Panel: a menu's header is drawn there, pinned above the scrolling content. Null outside a Panel. */
export const PanelHeaderSlot = createContext<((header: MenuHeaderProps | null) => void) | null>(null);

export type PanelScroll = {
  /** Scrolls the content to the end (a field at the bottom of a menu bringing itself into view). */
  scrollToEnd: () => void;
  /** Jumps back to the top (a menu swapping a long form for a short view). */
  scrollToTop: () => void;
  /** Brings the focused field to the panel's top, as when the keyboard opens (for when no keyboard shows: a hardware one). */
  scrollFocusedToTop: () => void;
};

/**
 * A page shown over the menu's content, in the same place (a dropdown's choices): its own header row in place of the
 * menu's, and its content filling the space the menu's content scrolls in. The menu stays mounted under it, where it was
 * scrolled to, and the sheet keeps its height.
 */
export type PanelPage = { header: MenuHeaderProps; content: ReactNode };

/**
 * Set by the Panel: shows `page` over the menu for `owner` (a stable id), or with null takes down `owner`'s page (another
 * owner's stays). Null outside a Panel.
 */
export const PanelPageContext = createContext<((owner: string, page: PanelPage | null) => void) | null>(null);

/** Set by the Panel around a shown page: the room for the keyboard, to end the page's scroll content with. */
export const PanelPageKeyboardRoom = createContext<ReactNode>(null);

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
