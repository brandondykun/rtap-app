import { useEffect } from 'react';
import { AppState } from 'react-native';

import { refreshLegal } from './refresh-legal';

/** Fetches the current Terms and Privacy on launch and whenever the app comes to the foreground, signed in or not. Mounted once at the root. */
export function useLegalRefresh(): void {
  useEffect(() => {
    void refreshLegal();
    const sub = AppState.addEventListener('change', (state) => {
      if (state === 'active') void refreshLegal();
    });
    return () => sub.remove();
  }, []);
}
