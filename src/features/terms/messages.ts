import type { Gate } from './terms-state';

type Shown = Exclude<Gate, 'none'>;

export const TITLE = 'Terms and Privacy';

export const EYEBROW: Record<Shown, string> = { first: 'Before you start', updated: 'Updated', account: 'Your account' };

export const SUBTITLE: Record<Shown, string> = {
  first: "Read RTAP's Terms and Privacy Policy, then agree to start using the app.",
  updated: 'The Terms or Privacy Policy changed. Read them, then agree to keep using RTAP.',
  account: "Your account hasn't agreed to the current Terms and Privacy Policy. Read them, then agree to keep using it.",
};

export const CHANGED = 'The Terms or Privacy Policy changed while you were reading. Read the new version, then agree.';
export const OFFLINE = "Couldn't reach RTAP. Check your connection, then tap Agree again.";
export const FAILED = "Couldn't record your agreement. Try again in a moment.";
