/**
 * How RTAP works, in the same words wherever it's told: the empty Missions screen, the Get started card and Help. Hosts
 * make a mission (free, offline), start sharing it (a plan or an Op Pass) and bring their team in; members join free.
 */

export type Step = { title: string; text: string };

export const HOST_TITLE = 'Host a mission';
export const HOST_STEPS: readonly Step[] = [
  { title: 'Create a mission', text: "A mission is a map for one operation or training day. It's free, and works offline on this phone." },
  { title: 'Start sharing', text: 'This puts it in front of your team. You need a plan, or a 72-hour Op Pass for a single operation.' },
  { title: 'Bring your team in', text: "Show them the mission's code to scan, or invite them by ID. They join free." },
];

export const JOIN_TITLE = "Joining someone's mission?";
export const JOIN_TEXT = 'Scan the mission code your host shows you, or accept their invite. Joining is always free.';

/** Help's further sections. */
export const HELP_SECTIONS: readonly Step[] = [
  {
    title: 'Plans and Op Passes',
    text: 'Only the host pays. A plan shares any of your missions, one at a time, with up to 9, 30, 120 or 300 players. An Op Pass shares one mission for 72 hours, from when you start sharing it.',
  },
  {
    title: 'When sharing stops',
    text: "Stop sharing whenever you're done: the map, your team and its history are kept. Sharing also stops after 24 hours unused, or when your plan or pass runs out. Start sharing again to pick up where you left off.",
  },
  {
    title: 'Missions on this phone',
    text: "Missions you haven't shared stay on this phone only, and work with no signal. Nothing leaves the phone until you start sharing.",
  },
];

export const HELP_TITLE = 'How RTAP works';
