import { useNavigation } from 'expo-router';
import { useEffect } from 'react';

import { useMenu } from '@/stores/menu';

/**
 * For a screen opened from the map menu (Settings, Team): closes the menu once the screen has slid in over the map, so
 * Back lands on a clear map. The menu isn't closed on the tap itself: that re-lays the map out in the same update as the
 * navigation and holds the slide up. Should the arrival never be reported, the menu closes as the screen goes.
 */
export function useCloseMenuOnceShown(): void {
  const navigation = useNavigation();
  useEffect(() => {
    const close = () => useMenu.getState().closeMenu();
    // The native stack's own event: `closing` is false for this screen arriving, true for it leaving.
    const stop = navigation.addListener('transitionEnd' as never, (e: { data?: { closing?: boolean } }) => {
      if (!e.data?.closing) close();
    });
    return () => {
      stop();
      close();
    };
  }, [navigation]);
}
