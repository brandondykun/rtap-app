import { useRouter } from 'expo-router';
import { useEffect, useRef, useState } from 'react';
import { Text, View } from 'react-native';

import { e2eLinksAllowed } from './e2e-sign-in';
import { freshInstall } from './fresh-install';

type Props = {
  channel: string | null;
  apiUrl: string | null;
  reload: () => Promise<void>;
};

/**
 * Maestro's reset link (`<scheme>://e2e-reset`): the app as if just installed (the developer menu's Fresh install: every
 * mission file, the session, the device's accounts and every persisted store back to defaults), then restarted, so the
 * Terms gate and the welcome come next. A flow starts this way instead of `launchApp` with `clearState`, which
 * reinstalls the app (slow, the first taps after it are ignored, and on the Simulator it has failed and left no app).
 * Not allowed in this build: home, nothing cleared. A file that wouldn't clear stays on screen in words, with no restart.
 * Design: root docs/superpowers/specs/2026-12-27-e2e-sign-in-link-design.md
 */
export function E2eResetScreen({ channel, apiUrl, reload }: Props) {
  const router = useRouter();
  const [error, setError] = useState<string | null>(null);
  const started = useRef(false);
  const allowed = e2eLinksAllowed(channel, apiUrl);

  useEffect(() => {
    if (!allowed) {
      router.replace('/');
      return;
    }
    if (started.current) return;
    started.current = true;
    void (async () => {
      try {
        const { failed } = await freshInstall();
        if (failed.length > 0) return setError(`could not clear ${failed.join(', ')}`);
        await reload();
      } catch (e: unknown) {
        setError(e instanceof Error ? e.message : String(e));
      }
    })();
  }, [allowed, reload, router]);

  return (
    <View testID="e2e-reset" className="flex-1 items-center justify-center bg-surface-sunken p-6">
      {error ? <Text className="text-center text-base text-text">{`Test reset link failed: ${error}`}</Text> : null}
    </View>
  );
}
