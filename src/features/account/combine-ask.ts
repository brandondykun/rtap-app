import type { Href } from 'expo-router';

/**
 * The open question of whether this device's missions join the account at sign-in: the sign-in waits on it while its
 * sheet (`/account/combine`) is shown, and the sheet answers it.
 */
let pending: ((yes: boolean) => void) | null = null;

/** Opens the sheet and resolves with its answer: true for Add and sign in, false for Cancel or the sheet closed. */
export function askCombine(router: { push: (href: Href) => void }, count: number, email: string): Promise<boolean> {
  pending?.(false);
  return new Promise<boolean>((resolve) => {
    pending = resolve;
    router.push({ pathname: '/account/combine', params: { count: String(count), email } });
  });
}

/** The sheet's answer; nothing once it's been given. */
export function answerCombine(yes: boolean) {
  const resolve = pending;
  pending = null;
  resolve?.(yes);
}
