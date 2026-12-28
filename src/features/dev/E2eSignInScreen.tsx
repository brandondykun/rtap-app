import { useRouter } from 'expo-router';
import { useEffect, useMemo, useRef, useState } from 'react';
import { Text, View } from 'react-native';

import { afterSignIn } from '@/features/account/after-sign-in';
import { useCombineConfirm } from '@/features/account/use-combine-confirm';
import { useProfile } from '@/stores/profile';

import { e2eLinksAllowed, fetchE2eSession, readE2eRefresh } from './e2e-sign-in';

type Props = {
  refresh: string | string[] | undefined;
  channel: string | null;
  apiUrl: string | null;
};

/**
 * Maestro's sign-in link (see `./e2e-sign-in`): signs in with the refresh token in the link and finishes as a sign-in
 * from the welcome does (the welcome marked seen, then `afterSignIn` opens the missions with nothing under them). Not
 * allowed in this build: home, nothing sent or done. A failure stays on screen in words, so the flow's next wait fails
 * with a screenshot that says why.
 */
export function E2eSignInScreen({ refresh, channel, apiUrl }: Props) {
  const router = useRouter();
  const { confirm } = useCombineConfirm();
  const [failure, setFailure] = useState<string | null>(null);
  const started = useRef(false);
  const allowed = e2eLinksAllowed(channel, apiUrl);
  const link = useMemo(() => readE2eRefresh(refresh), [refresh]);
  const error = allowed && 'problem' in link ? link.problem : failure;

  useEffect(() => {
    if (!allowed || !apiUrl) {
      router.replace('/');
      return;
    }
    if (!('refresh' in link) || started.current) return;
    started.current = true;
    const signIn = async () => {
      const res = await fetchE2eSession(link.refresh, apiUrl);
      useProfile.getState().markLandingSeen();
      // Two screens to leave: this one and the welcome under it (as Sign in replaced the welcome), so Missions is the
      // bottom screen with nothing to go back to. The device's missions join the account only once the person agrees,
      // as from Sign in (Cancel leaves this blank screen, signed out).
      await afterSignIn(res, 'welcome', 2, confirm);
    };
    signIn().catch((e: unknown) => setFailure(e instanceof Error ? e.message : String(e)));
  }, [allowed, apiUrl, confirm, link, router]);

  return (
    <View testID="e2e-sign-in" className="flex-1 items-center justify-center bg-surface-sunken p-6">
      {error ? <Text className="text-center text-base text-text">{`Test sign-in link failed: ${error}`}</Text> : null}
    </View>
  );
}
