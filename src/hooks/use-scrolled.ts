import { useCallback, useState } from 'react';
import type { NativeScrollEvent, NativeSyntheticEvent } from 'react-native';

/**
 * Whether a scroll view's content has moved up under a pinned header, for the divider native headers show only then.
 * Spread `onScroll` and `scrollEventThrottle` onto the scroll view; it re-renders only when the answer changes.
 */
export function useScrolled() {
  const [scrolled, setScrolled] = useState(false);
  const onScroll = useCallback((e: NativeSyntheticEvent<NativeScrollEvent>) => {
    const next = e.nativeEvent.contentOffset.y > 0;
    setScrolled((was) => (was === next ? was : next));
  }, []);
  return { scrolled, onScroll, scrollEventThrottle: 16 };
}
