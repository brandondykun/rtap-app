import type { SheetPoint } from '@/components/ui/SheetPoints';
/**
 * How RTAP works, in the same words wherever it's told: the empty Missions screen, the share box over the missions, the
 * join sheet and Help. Anyone makes missions (free, offline, no account); hosts sign in, start sharing one (a plan or an
 * Op Pass) and bring their team in; members join free, with a free account.
 */

/** A line with some words in bold: plain text, or `{ bold }` for the words to stand out. */
export type RichText = readonly (string | { bold: string })[];
export type Step = { title: string; text: RichText };

/** The line as plain text, for screen readers and tests. */
export const plainText = (text: RichText): string => text.map((part) => (typeof part === 'string' ? part : part.bold)).join('');

export const NO_MISSIONS_TITLE = 'No missions yet';
export const NO_MISSIONS_TEXT = 'A mission is a map for one operation or training day. Keep it on this device, or share it with your team.';

export const HOST_TITLE = 'Host a mission';

const MAKE: Step = { title: 'Create a mission', text: [{ bold: 'Free' }, ', no account needed, and works offline on this device.'] };
const SIGN_IN: Step = { title: 'Sign in or create an account', text: ["You need one to share or join. It's ", { bold: 'free' }, '.'] };
const SHARE: Step = { title: 'Start sharing', text: ['Needs a ', { bold: 'plan' }, ' or a ', { bold: '72-hour Op Pass' }, '.'] };
export const HOST_STEPS: readonly Step[] = [
  MAKE,
  SIGN_IN,
  SHARE,
  { title: 'Bring your team in', text: ['They scan or type your mission code, or you invite by ID. ', { bold: 'They join free' }, ' with a free account.'] },
];

/** The ways to use RTAP, each with what it needs: on your own, joining a team, hosting one. */
export const WAYS_TITLE = 'Ways to use RTAP';
export type Way = { key: 'solo' | 'join' | 'host'; title: string; text: string; needs: string };
export const WAYS: readonly Way[] = [
  { key: 'solo', title: 'On your own', text: 'Missions on this device, offline', needs: 'Free' },
  { key: 'join', title: 'Join a team', text: 'Scan or type their code', needs: 'Free account' },
  { key: 'host', title: 'Host a team', text: 'Share your mission', needs: 'Plan' },
];

export const JOIN_TITLE = 'Join a mission';
export const JOIN_TEXT = 'Scan or type the mission code your host shares. Joining is always free.';

/**
 * An empty Hosting group's card: the next step to host a mission, whichever it is (sign in, a plan, start sharing one,
 * or make one first).
 */
export const HOSTING_EMPTY = {
  title: 'Host a mission',
  signIn: { text: "Share a mission with your team. Sign in first; it's free.", action: 'Sign in' },
  plan: { text: 'Sharing needs a plan or an Op Pass. Only the host pays.', action: 'See plans' },
  start: { text: (mission: string) => `Share ${mission} with your team.`, action: 'Start sharing' },
  create: { text: 'Create a mission, then share it with your team.', action: 'Create' },
} as const;

/** An empty Joined group's card, and the Join on its heading once it has missions. */
export const JOINED_EMPTY = { title: 'Join a mission', text: "Scan or type your host's mission code. It's free.", action: 'Join' } as const;

/** Join a mission, signed out: joining needs an account. */
export const JOIN_SIGN_IN = {
  title: 'Join a mission',
  points: [
    { icon: 'account-group-outline', text: 'Joining a mission **needs an account**.' },
    { icon: 'account-plus-outline', text: '**No account yet?** Create one, free, from Sign in.' },
    { icon: 'check', tone: 'good', text: "**Joining is free.** The mission's host pays for sharing." },
  ] satisfies SheetPoint[],
  confirm: 'Sign in',
} as const;

/** Help's further sections. */
export const HELP_SECTIONS: readonly { title: string; text: string }[] = [
  {
    title: 'Plans and Op Passes',
    text: 'Only the host pays. A plan shares any of your missions, one at a time, with up to 9, 30, 120 or 300 members. An Op Pass shares one mission for 72 hours, from when you start sharing it.',
  },
  {
    title: 'When sharing ends',
    text: "End sharing whenever you're done: the map, your team and its history are kept. Sharing also stops by itself after 24 hours unused, or when your plan or pass runs out. Start sharing again to pick up where you left off.",
  },
  {
    title: 'Personal missions',
    text: "Missions you haven't shared are just for you. They stay on this device and work with no signal, unless you sync them to the cloud with a subscription to back them up and use them on other devices.",
  },
];

export const HELP_TITLE = 'How RTAP works';
