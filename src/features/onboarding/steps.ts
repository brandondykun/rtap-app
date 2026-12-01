/**
 * How RTAP works, in the same words wherever it's told: the empty Missions screen, the Get started card and Help. Anyone
 * makes missions (free, offline, no account); hosts sign in, start sharing one (a plan or an Op Pass) and bring their
 * team in; members join free, with a free account.
 */

/** A line with some words in bold: plain text, or `{ bold }` for the words to stand out. */
export type RichText = readonly (string | { bold: string })[];
export type Step = { title: string; text: RichText };

/** The line as plain text, for screen readers and tests. */
export const plainText = (text: RichText): string => text.map((part) => (typeof part === 'string' ? part : part.bold)).join('');

export const NO_MISSIONS_TITLE = 'No missions yet';
export const NO_MISSIONS_TEXT = 'A mission is a map for one operation or training day. Keep it on this device, or share it with your team.';
export const HOW_HOSTING_WORKS = 'How hosting works';

export const HOST_TITLE = 'Host a mission';
export const HOST_TEXT = 'Build your map, then share it with your team.';
/** Under Create mission: making one needs nothing. */
export const HOST_NOTE = 'No account needed. Share it later.';

const MAKE: Step = { title: 'Create a mission', text: [{ bold: 'Free' }, ', no account needed, and works offline on this device.'] };
const SIGN_IN: Step = { title: 'Sign in or create an account', text: ["You need one to share or join. It's ", { bold: 'free' }, '.'] };
const SHARE: Step = { title: 'Start sharing', text: ['Needs a ', { bold: 'plan' }, ' or a ', { bold: '72-hour Op Pass' }, '.'] };
export const HOST_STEPS: readonly Step[] = [
  MAKE,
  SIGN_IN,
  SHARE,
  { title: 'Bring your team in', text: ['They scan your code or you invite by ID. ', { bold: 'They join free' }, ' with a free account.'] },
];
/** Get started's steps: the last one says what to do with the mission now shared. */
export const GET_STARTED_STEPS: readonly Step[] = [
  MAKE,
  SIGN_IN,
  SHARE,
  { title: 'Bring your team in', text: ['Show them your mission code to scan, or invite by ID. ', { bold: 'They join free.' }] },
];

/** The ways to use RTAP, each with what it needs: on your own, joining a team, hosting one. */
export const WAYS_TITLE = 'Ways to use RTAP';
export type Way = { key: 'solo' | 'join' | 'host'; title: string; text: string; needs: string };
export const WAYS: readonly Way[] = [
  { key: 'solo', title: 'On your own', text: 'Missions on this device, offline', needs: 'Free' },
  { key: 'join', title: 'Join a team', text: 'Scan their code', needs: 'Free account' },
  { key: 'host', title: 'Host a team', text: 'Share your mission', needs: 'Plan' },
];

export const JOIN_TITLE = 'Join a mission';
export const JOIN_TEXT = 'Scan the code your host shows you. Joining is always free.';

/** Help's further sections. */
export const HELP_SECTIONS: readonly { title: string; text: string }[] = [
  {
    title: 'Plans and Op Passes',
    text: 'Only the host pays. A plan shares any of your missions, one at a time, with up to 9, 30, 120 or 300 players. An Op Pass shares one mission for 72 hours, from when you start sharing it.',
  },
  {
    title: 'When sharing stops',
    text: "Stop sharing whenever you're done: the map, your team and its history are kept. Sharing also stops after 24 hours unused, or when your plan or pass runs out. Start sharing again to pick up where you left off.",
  },
  {
    title: 'Missions on this device',
    text: "Missions you haven't shared stay on this device only, and work with no signal. Nothing leaves the device until you start sharing.",
  },
];

export const HELP_TITLE = 'How RTAP works';
