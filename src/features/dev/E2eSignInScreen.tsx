import { useRouter } from 'expo-router';
import { useEffect, useMemo, useRef, useState } from 'react';
import { Text, View } from 'react-native';

import { afterSignIn } from '@/features/account/after-sign-in';
import { useCombineConfirm } from '@/features/account/use-combine-confirm';
import { useProfile } from '@/stores/profile';

import { e2eAuthProblem, e2eLinksAllowed, parseE2eAuth } from './e2e-sign-in';

type Props = {
  auth: string | string[] | undefined;
  channel: string | null;
  apiUrl: string | null;
};

/**
 * Maestro's sign-in link (see `./e2e-sign-in`): signs in with the sign-in response in the link and finishes as a sign-in
 * from the welcome does (the welcome marked seen, then `afterSignIn` opens the missions with nothing under them). Not allowed in this build: home,
 * nothing done. A failure stays on screen in words, so the flow's next wait fails with a screenshot that says why.
 */
export function E2eSignInScreen({ auth, channel, apiUrl }: Props) {
  const router = useRouter();
  const { confirm } = useCombineConfirm();
  const [failure, setFailure] = useState<string | null>(null);
  const started = useRef(false);
  const allowed = e2eLinksAllowed(channel, apiUrl);
  const res = useMemo(() => parseE2eAuth(auth), [auth]);
  const error = allowed && !res ? e2eAuthProblem(auth) : failure;

  useEffect(() => {
    if (!allowed) {
      router.replace('/');
      return;
    }
    if (!res || started.current) return;
    started.current = true;
    useProfile.getState().markLandingSeen();
    // Two screens to leave: this one and the welcome under it (as Sign in replaced the welcome), so Missions is the
    // bottom screen with nothing to go back to. The device's missions join the account only once the person agrees,
    // as from Sign in (Cancel leaves this blank screen, signed out).
    afterSignIn(res, 'welcome', 2, confirm).catch((e: unknown) => setFailure(e instanceof Error ? e.message : String(e)));
  }, [allowed, confirm, res, router]);

  return (
    <View testID="e2e-sign-in" className="flex-1 items-center justify-center bg-surface-sunken p-6">
      {error ? <Text className="text-center text-base text-text">{`Test sign-in link failed: ${error}`}</Text> : null}
    </View>
  );
}
