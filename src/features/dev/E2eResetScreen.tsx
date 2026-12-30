import { useRouter } from 'expo-router';
import { useEffect, useRef, useState } from 'react';
import { Text, View } from 'react-native';

import { refreshLegal } from '@/features/terms/refresh-legal';
import { useTerms } from '@/stores/terms';

import { e2eLinksAllowed } from './e2e-sign-in';
import { firstRunProblem } from './first-run';
import { freshInstall } from './fresh-install';

/** A link parameter's one value (a repeated one: the first). */
const one = (v: string | string[] | undefined) => (Array.isArray(v) ? v[0] : v);

type Props = {
  /** `ready=1`: past the first run too, see below. */
  ready?: string | string[];
  /** With `ready`: the device's callsign, as if saved on the callsign sheet (none: Not now). */
  callsign?: string | string[];
  channel: string | null;
  apiUrl: string | null;
  reload: () => Promise<void>;
};

/**
 * Maestro's reset link (`<scheme>://e2e-reset`): the app as if just installed (the developer menu's Fresh install: every
 * mission file, the session, the device's accounts and every persisted store back to defaults), then restarted, so the
 * Terms gate and the welcome come next. A flow starts this way instead of `launchApp` with `clearState`, which
 * reinstalls the app (slow, the first taps after it are ignored, and on the Simulator it has failed and left no app).
 * With `ready=1` (`&callsign=…`) the reset leaves the first run done too, as its taps would (`./first-run`), and says
 * so (`e2e-reset-done`) instead of restarting: the flow restarts the app itself, which opens on Missions, signed out.
 * The app's own restart (expo-updates' reload) has left a blank screen on the Simulator, and a flow can't tell the
 * Missions from before the link from the one after it.
 * Not allowed in this build: home, nothing cleared. A file that wouldn't clear stays on screen in words, with no restart.
 * Design: root docs/superpowers/specs/2026-12-27-e2e-sign-in-link-design.md
 */
export function E2eResetScreen({ ready, callsign, channel, apiUrl, reload }: Props) {
  const router = useRouter();
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState(false);
  const pastFirstRun = one(ready) === '1';
  const deviceCallsign = one(callsign);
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
        if (pastFirstRun) {
          const problem = firstRunProblem(deviceCallsign);
          if (problem) return setError(problem);
          // The Terms agreed are the server's current ones, as a first run sees them: the copy on the device can be
          // older (published since it last asked), and the app would show it as updated once Missions asked again.
          // Offline: the copy on the device. The reset clears the fetched Terms; the gate would show the newer of them
          // and the bundled copy.
          await refreshLegal();
          const { failed } = await freshInstall({ latest: useTerms.getState().latest, callsign: deviceCallsign });
          return failed.length > 0 ? setError(`could not clear ${failed.join(', ')}`) : setDone(true);
        }
        const { failed } = await freshInstall();
        if (failed.length > 0) return setError(`could not clear ${failed.join(', ')}`);
        await reload();
      } catch (e: unknown) {
        setError(e instanceof Error ? e.message : String(e));
      }
    })();
  }, [allowed, deviceCallsign, pastFirstRun, reload, router]);

  return (
    <View testID="e2e-reset" className="flex-1 items-center justify-center bg-surface-sunken p-6">
      {error ? <Text className="text-center text-base text-text">{`Test reset link failed: ${error}`}</Text> : null}
      {done ? (
        <Text testID="e2e-reset-done" className="text-center text-base text-text">
          Test reset done
        </Text>
      ) : null}
    </View>
  );
}
