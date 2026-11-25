import { useEffect } from 'react';
import { AppState } from 'react-native';

import { useAccount } from '@/stores/account';

import { refreshMe } from './refresh-me';

/** Refreshes the signed-in user (subscription included) on launch and whenever the app comes to the foreground. Mounted once at the root. */
export function useMeRefresh(): void {
  useEffect(() => {
    const refresh = () => {
      if (useAccount.getState().user) void refreshMe();
    };
    refresh();
    const sub = AppState.addEventListener('change', (state) => {
      if (state === 'active') refresh();
    });
    return () => sub.remove();
  }, []);
}
