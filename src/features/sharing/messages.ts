import type { SheetPoint } from '@/components/ui/SheetPoints';

/**
 * Every line the app shows about sharing, in one place to review: what happened, then what to do next. Server refusals
 * get the app's own copy (`sharingMessage`), never a bare code or the server's line.
 * The exact lines fixed by the sharing plan (callsign, notices, the lapsed banner, wrong-kind codes, confirms, Request
 * sent) are marked "exact".
 */

/** What went wrong: the server's code (or `offline`, `unavailable`, `rate_limited`, `unknown`) and the server's line. */
export type SharingError = { code: string; message: string; waitSeconds?: number; data?: Record<string, unknown> };

/** What the user was doing, so the next step names the right button. */
export type SharingAction =
  | 'general'
  | 'invite'
  | 'join'
  | 'joinCode'
  | 'acceptInvite'
  | 'declineInvite'
  | 'cancelRequest'
  | 'approve'
  | 'declineRequest'
  | 'cancelInvite'
  | 'remove'
  | 'resetCode'
  | 'setSwitch'
  | 'missionIdentity'
  | 'loadTeam'
  | 'leave'
  | 'start'
  | 'addPass'
  | 'end'
  | 'stopLocations'
  | 'sync'
  | 'keepOnDevice';

/** How to try the action again, after "then …". */
const AGAIN: Record<SharingAction, string> = {
  general: 'try again',
  invite: 'send the invite again',
  join: 'scan the code again',
  joinCode: 'tap Request to join again',
  acceptInvite: 'tap Accept again',
  declineInvite: 'tap Decline again',
  cancelRequest: 'try again',
  approve: 'tap Approve again',
  declineRequest: 'tap Decline again',
  cancelInvite: 'tap Cancel again',
  remove: 'try again',
  resetCode: 'tap Reset again',
  setSwitch: 'change the switch again',
  missionIdentity: 'tap Save again',
  loadTeam: 'tap Try again',
  leave: 'tap Leave again',
  start: 'tap Start sharing again',
  addPass: 'tap Use pass again',
  end: 'tap End sharing again',
  stopLocations: 'tap Stop sharing again',
  sync: 'tap Sync to cloud again',
  keepOnDevice: 'tap Keep on device again',
};

/** Exact: `callsign_required`, and the callsign field's hint while signed in. */
export const CALLSIGN_REQUIRED = 'Set a callsign so your team can see who you are';

const SESSION_ENDED_CODES = ['not_authenticated', 'session_revoked', 'token_invalid'];

/** "30 seconds", "1 second", "5 minutes"; "a minute" when the server didn't say. */
function waitFor(seconds: number | undefined): string {
  if (seconds === undefined) return 'a minute';
  if (seconds <= 90) return `${seconds} ${seconds === 1 ? 'second' : 'seconds'}`;
  return `${Math.ceil(seconds / 60)} minutes`;
}

/** The app's copy for a code, or null when it has none. */
function appCopy(err: SharingError, action: SharingAction): string | null {
  const again = AGAIN[action];
  const loading = action === 'loadTeam';
  if (SESSION_ENDED_CODES.includes(err.code)) return `Your sign-in has ended on this device. Sign in again, then ${again}.`;
  switch (err.code) {
    case 'offline':
      // No internet, or a server that doesn't answer: the app can't tell which, so it claims neither.
      return `Couldn't reach RTAP. Check your connection, then ${again}.`;
    case 'unavailable':
      return "Sharing isn't available in this version of RTAP. Update the app to share missions.";
    case 'unknown':
      return loading
        ? `Something went wrong on the server. Wait a moment, then ${again}.`
        : `Something went wrong on the server, so it didn't go through. Wait a moment, then ${again}.`;
    case 'rate_limited':
      return `Too many tries in a short time. Wait ${waitFor(err.waitSeconds)}, then ${again}.`;
    case 'sharing_disabled':
      return `Sharing is switched off for now, so it didn't go through. Your missions still work on this device; ${again} later.`;
    case 'account_disabled':
      return "This account has been disabled, so it can't share. Contact support if you think that's a mistake.";
    case 'account_pending_deletion':
      return `This account is set to be deleted, so it can't share. Sign in again and keep the account, then ${again}.`;
    case 'email_not_confirmed':
      return `Your email isn't confirmed yet, so you can't ${action === 'sync' ? 'sync' : 'share'}. Enter the code we emailed you, then ${again}.`;
    case 'callsign_required':
      return CALLSIGN_REQUIRED;
    case 'not_allowed_to_invite':
      return 'Only the owner can invite or approve people in this mission right now. Ask the owner, or ask them to turn on Members can add people.';
    case 'not_mission_owner':
      return action === 'cancelInvite'
        ? "Only the person who sent this invite or the mission's owner can cancel it. Ask one of them to."
        : "Only the mission's owner can do that. Ask the owner to do it.";
    case 'user_not_found':
      return `No account has that ID. Check it with your teammate, then ${again}.`;
    case 'cannot_invite_self':
      return "That's your own ID. Scan or type your teammate's ID instead.";
    case 'already_invited':
      return 'They already have an invite to this mission. Ask them to accept it on their Missions list.';
    case 'already_requested':
      return "You've already asked to join that mission. Wait for an answer; your request shows under Joined on Missions.";
    case 'join_code_invalid':
      // Typed: the same as a code that isn't one at all.
      if (action === 'joinCode') return JOIN_CODE_SHEET.invalid;
      return "That code doesn't work; its host may have reset it. Ask them for the mission's current code.";
    case 'owner_cannot_leave':
      return "You own this mission, so you can't leave it. Delete it from your Missions list instead.";
    case 'already_member':
      switch (action) {
        case 'invite':
          return "They're already in this mission, so there's nothing to send.";
        case 'approve':
          return "They're already in this mission, so there's nothing to approve.";
        case 'join':
        case 'joinCode':
        case 'acceptInvite':
          return "You're already in that mission. It shows on your Missions list once it syncs.";
        default:
          return "They're already in this mission, so there's nothing else to do.";
      }
    case 'mission_full': {
      const count = seatCount(err);
      switch (action) {
        case 'approve':
          return `This mission is full${count}, so they weren't added. Remove someone, or upgrade the host's plan, then ${again}.`;
        case 'join':
        case 'joinCode':
        case 'acceptInvite':
          return `That mission is full${count}, so you couldn't join. Ask its host to make room, then ${again}.`;
        default:
          return `This mission is full${count}. Someone has to leave or be removed first, then ${again}.`;
      }
    }
    case 'mission_not_running':
      switch (action) {
        case 'approve':
          return `This mission isn't being shared, so they weren't added. Its host needs to start sharing it; then ${again}.`;
        case 'join':
        case 'joinCode':
        case 'acceptInvite':
          return `That mission isn't being shared right now, so you couldn't join. Ask its host to start sharing it, then ${again}.`;
        default:
          return `This mission isn't being shared. Its host needs to start sharing it; then ${again}.`;
      }
    case 'no_entitlement':
      return `Sharing a mission needs a subscription or an Op Pass, and this account has neither. Get one in Plans, then ${again}. Your missions still work on this device.`;
    case 'mission_limit':
      return 'Max missions in the cloud reached. Delete an old mission, then try again.';
    case 'no_subscription':
      return `Syncing a mission to the cloud needs a subscription; an Op Pass doesn't cover it. Get one in Plans, then ${again}.`;
    case 'mission_shared': {
      // The server's own line is left alone; `data.name`: the mission's name, when the caller knows it.
      const who = typeof err.data?.name === 'string' && err.data.name ? err.data.name : 'It';
      return `${who} was shared with your team, so it stays in the cloud as a hosted mission. Nothing changed on this device.`;
    }
    case 'other_mission_running': {
      const name = typeof err.data?.name === 'string' ? `"${err.data.name}"` : 'Another of your missions';
      return `${name} is already being shared, and you can share one mission at a time. End sharing it, then ${again}.`;
    }
    case 'over_seat_cap': {
      const players = err.data?.players;
      const seats = err.data?.seats;
      const counts = typeof players === 'number' && typeof seats === 'number' ? ` It has ${players} members and your plan allows ${seats}.` : '';
      return `This mission has more members than your plan allows, so it didn't start.${counts} Remove someone or upgrade, then ${again}.`;
    }
    case 'op_pass_needed':
      return `Only one of your Op Passes covers this mission, and a pass is only used when you pick it. ${again[0].toUpperCase()}${again.slice(1)} to pick one: its 72 hours start then.`;
    case 'op_pass_unavailable':
      return `That Op Pass has already been used, so it can't be used here. Pick another, then ${again}.`;
    case 'op_pass_too_small': {
      const seats = typeof err.data?.seats === 'number' ? ` (${err.data.seats})` : '';
      return `That Op Pass doesn't add room: the mission already has room for as many members${seats}. Pick a bigger one, then ${again}.`;
    }
    case 'needs_fixing':
      return `Some of this mission's changes can't be shared as they are. Fix the problems in Activity, then ${again}.`;
    case 'not_uploaded':
      if (action === 'sync') return "This mission is still uploading. Stay connected: it's synced once it has uploaded.";
      return `This mission is still uploading, so it hasn't started. Stay connected until it has uploaded, then ${again}.`;
    case 'not_found':
      switch (action) {
        case 'acceptInvite':
        case 'declineInvite':
          return 'That invite is no longer open: it was cancelled or already answered. The list is up to date now.';
        case 'cancelRequest':
          return 'That request is already gone. The list is up to date now.';
        case 'approve':
        case 'declineRequest':
          return 'That request is no longer waiting: it was withdrawn or already answered. The list is up to date now.';
        case 'cancelInvite':
          return 'That invite is already gone: it was answered or cancelled. The list is up to date now.';
        case 'remove':
          return "They're no longer in this mission. There's nothing else to do.";
        default:
          return "This mission isn't shared with you any more: it was deleted, or you're no longer in it. Your Missions list catches up when it syncs.";
      }
  }
  return null;
}

/** " (9 of 9 members)" when the server said, else nothing. */
function seatCount(err: SharingError): string {
  const players = err.data?.players;
  const seats = err.data?.seats;
  return typeof players === 'number' && typeof seats === 'number' ? ` (${players} of ${seats} members)` : '';
}

/** Whether the app has its own copy for a code (else the general line is shown). */
export const hasAppCopy = (code: string): boolean => appCopy({ code, message: '' }, 'general') !== null;

/**
 * The line to show for a sharing failure while doing `action`: what happened and what to do next. A code the app has no
 * copy for (`invalid`, `permission_denied`, one added to the server later) gets a general line: most likely this version
 * sends something the server no longer takes.
 */
export function sharingMessage(err: SharingError, action: SharingAction = 'general'): string {
  return appCopy(err, action) ?? `RTAP couldn't do that. Update the app, then ${AGAIN[action]}.`;
}

/** Exact: the callsign a member asked for in this mission is another member's. */
export const callsignTaken = (callsign: string): string =>
  `The callsign ${callsign} is already taken in this mission. Callsigns within a mission must be unique. Choose another.`;
/** Exact: under the account's callsign (Account, Name and rank). */
export const CALLSIGN_DEFAULT_LINE = 'Your default. You can set a different callsign and rank in each mission on its Team screen.';

// Team

/** Team's error line when its join requests and invites didn't load (the mission code syncs, so it never fails to). */
export function teamLoadFailed(err: SharingError): string {
  return `Couldn't load join requests and invites. ${sharingMessage(err, 'loadTeam')}`;
}
export const TRY_AGAIN = 'Try again';
export const DEPARTING = "You're no longer in this mission, so there's no team to show. Go back to Missions; a notice there says what happened.";
export const NOT_A_PUBLIC_ID = "That isn't a public ID. Check it and type it again; it looks like ABCD-2345.";
/** Exact. */
export const RESET_CODE_CONFIRM = 'Reset the code? The old code stops working.';
/** Exact. */
/** Force remove's sheet on Team: the member goes at once, and the mission goes from their device with no copy. */
/** Remove's sheet on Team: the member goes at once, and keeps a copy of the mission on their device. */
export const REMOVE = {
  title: 'Remove?',
  points: (callsign: string, mission: string): SheetPoint[] => [
    { icon: 'account-remove-outline', text: `**${callsign} leaves ${mission}** at once.` },
    { icon: 'check', tone: 'good', text: `**They keep a copy** of ${mission} on their device.` },
  ],
  confirm: 'Remove',
};
export const FORCE_REMOVE = {
  title: 'Force remove?',
  points: (callsign: string, mission: string): SheetPoint[] => [
    { icon: 'account-remove-outline', text: `**${callsign} leaves ${mission}** at once.` },
    { icon: 'cellphone-remove', text: `**${mission} is deleted from their device**, with no copy kept.` },
    { icon: 'alert-outline', tone: 'danger', text: "This can't be undone." },
  ],
  confirm: 'Force remove',
};
export const inviteSent = (who: string) => `Invite sent to ${who}`;

// Start sharing and End sharing (a mission's host). The words, everywhere: LIVE while it shares; ENDED when someone
// ended it (End sharing); STOPPED when it stopped by itself (unused for a day, or the plan or Op Pass ran out); NOT
// STARTED before it ever shared. "Stop" is only ever for stopping by itself.

export const START_SHARING = 'Start sharing';
export const END_SHARING = 'End sharing';
/** Team's sharing card, for a personal mission: it's on this phone only until its host starts sharing it. */
export const PERSONAL_MISSION = 'Only on this device. Start sharing to bring your team in.';
/** Exact: the owner's button on Team, its confirm sheet, and the toast after. */
export const STOP_LOCATIONS = {
  button: "Stop everyone's location sharing",
  title: "Stop everyone's location sharing?",
  points: (mission: string): SheetPoint[] => [
    { icon: 'map-marker-off-outline', text: `Everyone's location sharing in ${mission} will turn off. They can turn it back on themselves.` },
  ],
  confirm: 'Stop sharing',
  done: "Everyone's location sharing is off.",
  /** Learn more, under the button: what it does, for the owner reading it on Team. */
  help: {
    link: 'Learn more',
    title: "Stop everyone's location sharing",
    points: [
      {
        icon: 'map-marker-off-outline',
        text: "**Turns location sharing off for everyone** in this mission, you included. No one sees where anyone else is until they turn theirs back on.",
      },
      { icon: 'bell-outline', text: "Members see a notice and can turn theirs back on. **Sharing doesn't end**: your team still sees changes to the map." },
      { icon: 'alert-outline', tone: 'danger', text: 'Avoid it during a live mission, when your team relies on seeing where everyone is.' },
    ] satisfies SheetPoint[],
  },
};
/** Team's + Invite and the sheet it opens: the two ways to invite someone. */
export const INVITE_CHOICE = {
  button: 'Invite',
  title: 'Invite someone',
  message: 'Their QR code or public ID sends them an invite; they accept it on their Missions list. Joining is free.',
  scan: { title: 'Scan their code', text: 'Point your camera at the QR code on their device.' },
  type: { title: 'Enter ID', text: 'Type the public ID from their Account screen.' },
} as const;
/** Team's Teammates with nobody in it yet: one row, which opens the same sheet. */
export const NO_TEAMMATES = { title: 'No teammates yet', text: 'Invite people to join this mission.' } as const;
/** Under a member's mission name on Team: whose it is. */
export const HOSTED_BY = 'Hosted by';

/** Exact. */
export const END_CONFIRM = {
  title: 'End sharing?',
  /** Team's dialog says it in one line; the ⋯ sheet lists `points`. */
  message: "Your team can look at it but not change it, and live locations turn off. Everything is kept; start sharing again to pick up where you left off.",
  points: [
    { icon: 'eye-outline', text: 'Your team can **look but not change** anything.' },
    { icon: 'map-marker-off-outline', text: '**Live locations turn off** for everyone.' },
    { icon: 'check', tone: 'good', text: '**Everything is kept.** Start sharing again to pick up where you left off.' },
  ] satisfies SheetPoint[],
  confirm: 'End sharing',
};
export const STARTING = 'Starting…';
export const ENDING = 'Ending…';
/** A toast when sharing starts from Missions (Team shows it on its card instead). */
export const sharingStarted = (name: string) => `${name} is shared. Show your team its code to bring them in.`;

/** "7/9 members", or "7 members" when no plan covers the mission (as the mission card says it). */
export const playersLine = (players: number, seats: number | null): string => `${membersCount(players, seats)} ${membersWord(players, seats)}`;

/** Why a shared mission isn't running, for its sharing card; `host`: the one who can start it is reading it. */
export function notRunningLine(state: 'not_started' | 'ended' | 'idle' | 'lapsed' | 'stopped', host: boolean): string {
  switch (state) {
    case 'stopped':
      // Stopped on its own, the reason not known here: unused for a day, or the host's plan ended.
      return host
        ? 'Stopped by itself: unused for 24 hours, or your plan ran out. Start sharing again to pick up where you left off.'
        : 'Stopped by itself. You can look but not change it until its host starts sharing it again.';
    case 'not_started':
      return host ? 'Not shared yet. Start sharing to bring your team in.' : 'Not shared yet. Its host needs to start sharing it.';
    case 'ended':
      return host
        ? 'Sharing ended. Start sharing again to pick up where you left off.'
        : 'Its host ended sharing. You can look but not change it until they start sharing again.';
    case 'idle':
      return host
        ? 'Stopped by itself after 24 hours unused. Start sharing again to pick up where you left off.'
        : 'Stopped by itself after 24 hours unused. Its host can start sharing it again.';
    case 'lapsed':
      return host
        ? 'Stopped: your subscription or Op Pass has ended. Get a subscription or an Op Pass in Plans, then start sharing again.'
        : "Stopped: its host's subscription or Op Pass has ended. You can look but not change it until they start sharing again.";
  }
}

/** A live mission's line, before its players (`playersLine`). */
export const RUNNING_PREFIX = 'Live · ';
/** A running mission's line: its players. */
export const runningLine = (players: number, seats: number | null): string => `${RUNNING_PREFIX}${playersLine(players, seats)}`;
/** Read out after a full mission's players (their count is red on screen). */
export const MISSION_AT_CAPACITY = 'mission full';

// Seats: a full mission, too many players to start, and picking the plan or Op Pass

/** Under a full running mission, for its host: how to make room for more, with See plans (and Use an Op Pass when they have a bigger one). */
export const fullMissionHint = (hasBiggerPass: boolean) =>
  hasBiggerPass
    ? 'No seats left. Use one of your Op Passes for more members, or upgrade your subscription or get a larger Op Pass in Plans.'
    : 'No seats left. To add more members, upgrade your subscription or get a larger Op Pass in Plans.';

/** A stopped mission with more players than anything the host has allows: remove players, or get a bigger plan or pass. */
export function overSeatsLine(players: number, seats: number): string {
  const extra = players - seats;
  return `Too many members to share it: ${players}, and your plan allows ${seats}. Remove ${extra} ${extra === 1 ? 'member' : 'members'} below, or upgrade your subscription or get a larger Op Pass in Plans, then start sharing.`;
}

/** The Start with… sheet. */
export const START_WITH = {
  title: 'Start with',
  hint: 'Pick what covers this mission. An Op Pass starts its 72 hours when you tap Start sharing, and stays with this mission.',
  submit: 'Start sharing',
} as const;
/** The Use an Op Pass sheet, over a running mission. */
export const USE_PASS = {
  title: 'Use an Op Pass',
  hint: 'Room for more members on this mission. The pass starts its 72 hours when you tap Use pass, and stays with this mission.',
  submit: 'Use pass',
} as const;
/** An option's second line: its players, and what it is. */
export function coverDetail(option: { kind: 'subscription' | 'pass'; seats: number; count?: number }): string {
  if (option.kind === 'subscription') return `Up to ${option.seats} members · your subscription`;
  const more = option.count && option.count > 1 ? ` · ${option.count} unused` : '';
  return `Up to ${option.seats} members · 72 hours${more}`;
}
/**
 * Under a running mission's line, while an Op Pass is on it: when its end stops sharing (for everyone), or, for the
 * host, that their subscription carries the mission on after it. `pass`: "Platoon Op Pass"; `when`: its end, formatted.
 */
export function passLine(pass: string, when: string, endsSharing: boolean, host: boolean): string | null {
  if (endsSharing) return `Sharing stops ${when}, when ${host ? 'your' : 'its'} ${pass} ends.`;
  return host ? `${pass} until ${when}. Your subscription covers the mission after that.` : null;
}

/** Toasts once it's done. */
export const passAdded = (name: string, seats: number) => `${name} in use: room for ${seats} members for the next 72 hours.`;

// The scanner

/** Exact: a request to join was sent. */
export const requestSent = (mission: string) => `Request sent to ${mission}`;
/** Join a mission, signed in: the two ways to give the host's code. */
export const JOIN_CHOICE = {
  title: 'Join a mission',
  message: "Your host's mission code asks to join; they approve it. Joining is free.",
  scan: { title: 'Scan QR code', text: "Point your camera at the code on your host's device." },
  type: { title: 'Enter code', text: 'Type the 8-character code your host sent you.' },
} as const;
/** Enter code, over the scanner: a mission's join code typed instead of scanned. */
export const JOIN_CODE_SHEET = {
  title: 'Enter mission code',
  hint: "Ask the host for it: it's under the QR on their Mission code screen.",
  invalid: 'Invalid code. Double check the code and try again.',
  submit: 'Request to join',
  button: 'Enter code',
} as const;
/** Shown with a spinner while a scanned code's invite or request is sent. */
export const SCAN_SENDING = {
  person: 'Sending the invite…',
  mission: 'Sending your request to join…',
} as const;
/** Shown with a spinner on Team while pending invites are fetched again (back from the scanner, or after a typed invite). */
export const UPDATING_INVITES = 'Updating pending invites…';
/** My code, on Account: your own code, for a teammate to scan. */
export const MY_CODE_HEADING = 'Your QR code';
export const MY_CODE_HINT = "A teammate scans it in RTAP to invite you to their mission, or types the ID above. Turn your screen brightness up if it won't scan.";
/** The mission code sheet. */
export const MISSION_CODE_HEADING = 'Scan it or type it in RTAP to request to join';
/** What Share sends: the code, and where to type it. */
export const missionCodeShareText = (mission: string, code: string) =>
  `Join ${mission ? `"${mission}" ` : 'my mission '}in RTAP: on Missions, tap Join a mission, then Enter code, and type ${code}.`;
export const MISSION_CODE_HINT = "Turn your screen brightness up if it won't scan.";
export const MISSION_CODE_NOT_SYNCED = "The mission code hasn't reached this device yet. Connect to the internet; it shows here once it arrives.";
export const RESET_CODE_HINT = 'Code shared with the wrong people? Reset it — the old one stops working.';
/** After a reset, until the sheet closes: by the code, in place of the hint, and read out. */
export const RESET_CODE_DONE = { mark: 'New code', line: 'Code reset. The old code no longer works.', spoken: 'Code reset' } as const;
/** Under Invite by ID's field: where to find a public ID. */
export const INVITE_BY_ID_HINT = "Ask them for it — it's on their Account screen, under Public ID.";
/** Under Members can add people, the owner's switch: what it lets members do. */
export const MEMBERS_CAN_INVITE_HINT = 'Invite people and approve requests to join.';
/** Under the mission code for a member: scanning only asks; who answers. */
export const missionCodeAsks = (ownerCallsign: string) => `Anyone who scans or types this code asks to join. ${ownerCallsign} approves requests.`;
export const MISSION_CODE_ASKS_APPROVER = 'Anyone who scans or types this code asks to join. Requests show on Team, where you can approve them.';
/** The scanner's title, over the camera (shown in capitals). */
export const SCAN_TITLE = {
  person: 'Invite a teammate',
  mission: 'Join a mission',
} as const;
/** The scanner's prompt: what to point at, and what happens once it reads. */
export const SCAN_PROMPT = {
  person: { heading: "Point at a teammate's QR code", body: 'It scans on its own. They find their code on their Account screen, and get an invite to this mission.' },
  mission: { heading: "Point at a mission's QR code", body: 'It scans on its own. The mission owner gets your request to join.' },
} as const;
/** The scanner's status while nothing is being sent (shown in capitals). */
export const SCAN_LOOKING = 'Looking for a code';
/** Exact. */
export const WRONG_KIND_MISSION = "That's a mission code. Scan a person's code to invite them.";
/** Exact. */
export const WRONG_KIND_PERSON = "That's a person's code. Scan a mission's code to request to join.";
/** Exact. */
export const NOT_AN_RTAP_CODE = "That isn't an RTAP code. Scan a code shown in the RTAP app.";
export const SCAN_NO_MISSION = "There's no mission to invite them to. Open the scanner from a mission's Team screen to invite someone.";
export const CAMERA_DENIED = "Camera access is off, so codes can't be scanned. Tap Open Settings, turn on Camera, then come back.";
/** Denied, but the system will still ask (Android's first denial). */
export const CAMERA_DENIED_ASK = "Camera access is off, so codes can't be scanned. Tap Allow camera to turn it on.";

// Invites and requests on Missions

/** Exact. */
export const WAITING_FOR_APPROVAL = 'Waiting for approval';
/** Exact. */
export const REQUEST_DECLINED = 'Declined';
export const CANCEL_REQUEST_TITLE = 'Cancel request?';
export const cancelRequestConfirm = (mission: string) => `You'll stop waiting to join ${mission}. To ask again, scan its code.`;
export const inviteAccepted = (mission: string) => `You joined ${mission}. It shows on your Missions list once it syncs.`;

// Signed out

/** Exact: Start sharing while signed out (a mission's ⋯ sheet): an account comes first, with the way to get one. */
export const SIGN_IN_TO_SHARE = {
  title: 'Sign in to share',
  points: (mission: string): SheetPoint[] => [
    { icon: 'account-group-outline', text: `Sharing ${mission} with your team **needs an account**.` },
    { icon: 'account-plus-outline', text: '**No account yet?** Create one, free, from Sign in.' },
    { icon: 'star-outline', text: 'Sharing then needs a **plan or an Op Pass**.' },
  ],
  confirm: 'Sign in',
  cancel: 'Not now',
};

// Leave

/** Exact: Leave's confirmation (Team, and a member's mission card): the title, the line, and the two ways to leave. */
export const leaveTitle = (mission: string) => `Leave ${mission}?`;
/** Team's dialog says it in one line; the ⋯ sheet lists `LEAVE_POINTS`. */
export const LEAVE_MESSAGE = "You won't see your team's changes any more.";
export const LEAVE_POINTS: SheetPoint[] = [
  { icon: 'eye-off-outline', text: "You **won't see your team's changes** any more." },
  { icon: 'content-copy', text: '**Keep a copy** to have it on this device, yours to change.' },
  { icon: 'trash-can-outline', text: '**Without a copy**, it goes from this device.' },
];
export const KEEP_A_COPY = 'Keep a copy';
export const LEAVE_WITHOUT_COPY = 'Leave without a copy';

/** What a failed leave says: what happened, and what to do next. */
export const leaveMessages = {
  notOnPhone: "That mission isn't on this device any more, so there's nothing to leave.",
  signedOut: (name: string, copied = false) =>
    `You're signed out, so you're still in ${name}.${copied ? ' Your copy is kept on this device.' : ''} Sign in, then tap Leave again.`,
  offline: (name: string) => `Couldn't reach the server, so leaving ${name} was unsuccessful. Make sure you're online, then try again.`,
  unreachable: (name: string) => `Couldn't reach the server, so you're still in ${name}. Try Leave again in a moment.`,
  copyFailed: (name: string) => `Couldn't make the copy on this device, so you're still in ${name}. Try Leave again.`,
  /** `nextStep`: the refusal's reason and what to do about it, as whole sentences (`refusalNextStep`). */
  refused: (name: string, nextStep: string, copied: boolean) =>
    `Leaving ${name} didn't work, so you're still in the shared mission.${copied ? ' Your copy is kept on this device.' : ''} ${nextStep}`,
  noAnswer: (name: string, copied: boolean) =>
    `The connection dropped while leaving ${name}, so it may not have gone through.${copied ? ' Your copy is kept on this device.' : ''} If ${name} is still on your Missions list, tap Leave again.`,
  /** The server answered with an error of its own (5xx): it may have applied the leave. */
  serverError: (name: string, copied: boolean) =>
    `RTAP's server had a problem, so we can't tell whether you left ${name}.${copied ? ' Your copy is kept on this device.' : ''} If ${name} is still on your Missions list, wait a moment, then tap Leave again.`,
  /** The server check before leaving refused (account disabled, rate limited…): `nextStep` says why and what to do. */
  stillIn: (name: string, nextStep: string) => `You're still in ${name}. ${nextStep}`,
  notMember: (name: string, copied: boolean) =>
    `You're no longer in ${name}, so there was nothing to leave: an earlier Leave may have gone through, or you left or were removed on another device.${copied ? ' Your copy is kept on this device.' : ''} ${name} is off your Missions list now; there's nothing else to do.`,
  /** Leave threw (a bug, or the file failed): it may have got as far as the server. */
  unexpected: (name: string) => `Something went wrong while leaving ${name}, so it may not have finished. If ${name} is still on your Missions list, tap Leave again.`,
};

/** A refused leave's reason and next step, as whole sentences: the callsign line ends with "then tap Leave again". */
export function refusalNextStep(error: SharingError): string {
  if (error.code === 'callsign_required') return `${CALLSIGN_REQUIRED}, then tap Leave again.`;
  return sharingMessage(error, 'leave');
}

// Departure notices (exact)

/**
 * Why a mission went: a departure reason, `left_no_copy` (left on another phone, no copy kept), `left_here` /
 * `left_here_no_copy` (left on this phone, with or without a copy, its answer not heard), `not_covered` (the owner's
 * mission taken off the server: nothing paid for it) / `not_covered_member` (the same, to a member), or '' when unknown.
 */
export function noticeLine(reason: string, name: string, callsign = '', accountCallsign = ''): string {
  switch (reason) {
    case 'callsign_numbered':
      return `${accountCallsign} is already taken in ${name}, so you're ${callsign} there. Change it on its Team screen.`;
    case 'callsign_kept':
      return `${accountCallsign} is already taken in ${name}, so you're still ${callsign} there. Change it on its Team screen.`;
    case 'removed':
      return `You were removed from ${name}. Your copy is kept on this device.`;
    case 'mission_deleted':
      return `${name} was deleted by its owner. Your copy is kept on this device.`;
    case 'removed_not_here':
      return `You were removed from ${name}.`;
    case 'mission_deleted_not_here':
      return `${name} was deleted by its owner.`;
    case 'left':
      return `You left ${name} on another device and kept a copy.`;
    case 'left_no_copy':
      return `You left ${name} on another device without keeping a copy.`;
    case 'left_here':
      return `You left ${name}. Your copy is kept on this device.`;
    case 'left_here_no_copy':
      return `You left ${name}.`;
    case 'force_removed':
      return `${name} was removed from this device by its owner.`;
    case 'not_covered':
      return `${name} is no longer in the cloud because you're not subscribed. This device kept its own copy, as does any other device you're signed in on. See plans to sync again.`;
    case 'not_covered_member':
      return `${name} is no longer shared by its host. Your copy is kept on this device.`;
    case 'kept_on_device':
      return `${name} is no longer synced. This device kept its own copy.`;
    default:
      return `${name} is no longer on this device.`;
  }
}

// The map of a mission that has gone (popup)

/** The gone sheet's title and line, by why the mission went. Never names who did it (a deletion says its host). With `copy`, the copy is on the phone. */
export function missionGoneText(reason: string, name: string, copy: boolean): { title: string; message: string } {
  const mission = name || 'this mission';
  const next = copy ? 'Your copy is kept on this device: open it to keep working, or go to Missions.' : 'Go to Missions to open another mission.';
  switch (reason) {
    case 'mission_deleted': {
      // Its host is the only one who can delete it: said by role, never by name.
      const then = copy ? 'A copy of this mission has been saved to your device. Open your copy to continue working.' : next;
      return { title: 'Mission deleted', message: `${capitalize(mission)} was deleted by its host. ${then}` };
    }
    case 'left':
    case 'left_no_copy':
      return { title: 'You left this mission', message: `You left ${mission} on another device. ${next}` };
    case 'removed':
    case 'force_removed':
      return { title: 'Removed from mission', message: `You've been removed from ${mission}. ${next}` };
    default:
      return { title: 'Mission no longer available', message: `${capitalize(mission)} is no longer on this device. ${next}` };
  }
}
const capitalize = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);
export const OPEN_MY_COPY = 'Open my copy';
export const GO_TO_MISSIONS = 'Go to Missions';

// A shared mission that isn't running, for a member (not its host): view only

/** Under the name on its Missions card. */
export const LOCKED_LINE = 'Not live: view only';
/**
 * A mission card's run tag: Live while it shares; Ended when someone ended it; Stopped when it stopped by itself (unused
 * for a day, or the host's plan or Op Pass ran out); Not started before it ever shared.
 */
export const RUN_TAG: Record<'running' | 'not_started' | 'ended' | 'stopped', string> = {
  running: 'Live',
  not_started: 'Not started',
  ended: 'Ended',
  stopped: 'Stopped',
};
/** The sheet when it's tapped (NotLiveSheet): open it to look, or make a copy to keep working on your own. */
export const lockedTitle = (name: string) => `${name} isn't live`;
export const LOCKED_MESSAGE =
  "This mission isn't being shared right now, so you can view the map, but you cannot make changes until the host starts sharing again. Make a copy to keep working on your own.";
export const OPEN_VIEW_ONLY = 'Open';
/** A toast on the map when the mission stops while it's open. */
export const STOPPED_WHILE_OPEN = "This mission isn't being shared any more, so you can look at it but not change it. Its host can start sharing it again.";
export const MAKE_A_COPY = 'Make a copy';
export const COPY_FAILED = "Couldn't make a copy on this device. Tap Make a copy again.";

// Missions grouped by kind: Hosting (yours, started), Joined (someone else's) and Personal (only yours: on this device, or
// synced to the cloud, never started)

export type MissionKind = 'hosting' | 'joined' | 'local';
/** Each group's filter pill, heading and line under it. */
export const MISSION_KINDS: Record<MissionKind, { pill: string; heading: string; hint: string }> = {
  hosting: { pill: 'Hosting', heading: 'Hosting', hint: 'You own these and share them with your team.' },
  joined: { pill: 'Joined', heading: 'Joined', hint: 'Hosted by someone else. You see what they share.' },
  local: { pill: 'Personal', heading: 'Personal', hint: 'Just for you, not shared yet. Start one to bring your team in.' },
};
/** Under Personal's heading when its filter shows it empty (Hosting's and Joined's have a dashed card instead). */
export const NO_LOCAL_MISSIONS = 'None yet. Tap New to make a mission: it stays on this device unless you sync it or start sharing it.';
/** A Personal card's tag: Synced (kept on the server, on all your devices) or On device (only on this one). */
export const PLACE_TAG = { synced: 'Synced', device: 'On device' } as const;
export type MissionPlace = keyof typeof PLACE_TAG;

// A shared mission's card: who hosts it and its members, and when its run state last changed

/** "You host" or "Host VIPER 1" (the callsign is set apart by the card). */
export const YOU_HOST = 'You host';
/** Sync to cloud and Keep on this device only (a personal mission's ⋯ sheet), and the warning while one is frozen. */
export const SYNC_TO_CLOUD = { title: 'Sync to cloud', subtitle: 'Back it up and use it on other devices', busy: 'Uploading…' } as const;
export const syncingToast = (mission: string) => `${mission} is syncing to the cloud.`;
export const KEEP_ON_DEVICE = {
  title: 'Keep on this device only',
  subtitle: 'Stop syncing it',
  confirmTitle: 'Keep on this device only?',
  points: [
    { icon: 'cloud-off-outline', text: '**Stops syncing.** It stays on this device.' },
    { icon: 'devices', text: "If you're signed in on other devices, each **keeps its own copy**, and changes no longer reach each other." },
  ] satisfies SheetPoint[],
  confirm: 'Keep on device',
} as const;
/**
 * Delete's confirm: where it goes from (`where`: `local`, only this device; `synced`, the account's own in the cloud;
 * `shared`, a mission its team has), and that it can't be undone.
 */
export const DELETE_CONFIRM = {
  title: (mission: string) => `Delete ${mission}?`,
  points: (where: 'local' | 'synced' | 'shared'): SheetPoint[] => [
    ...(where === 'synced'
      ? [{ icon: 'devices' as const, text: "**Deleted from this device and the cloud**, and from any other device you're signed in on." }]
      : where === 'shared'
        ? [{ icon: 'account-group-outline' as const, text: "**Deleted from the cloud.** Everyone on your team **keeps their own copy**." }]
        : []),
    { icon: 'alert-outline', tone: 'danger', text: "This can't be undone." },
  ],
  confirm: 'Delete',
} as const;
/**
 * A frozen mission (no subscription or Op Pass covers it): `name` is the mission's, `until` when it comes off the server, formatted;
 * `synced`: the owner's synced personal mission, else one they host for a team.
 */
export const frozenWarning = (name: string, until: string, synced: boolean) =>
  synced
    ? `Your subscription ended, so changes here no longer sync. On ${until}, ${name} leaves the cloud and this device keeps its own copy, as does any other device you're signed in on. Subscribe again before then to keep syncing.`
    : `Your plan or Op Pass for ${name} ended, so changes no longer reach your team. On ${until}, it leaves the cloud and each device keeps its own copy. Renew before then to keep everything, team included.`;
export const SEE_PLANS = 'See plans';
/** Signed in with no subscription, Sync to cloud says so in the sheet, with See plans (an Op Pass covers sharing, not syncing). */
export const SUBSCRIBE_TO_SYNC = {
  title: 'Sync needs a subscription',
  points: [
    { icon: 'check', tone: 'good', text: "**Still works on this device**, with nothing lost while it isn't syncing." },
    { icon: 'cloud-sync-outline', text: 'Syncing **backs it up** and keeps it the same on any device you sign in on.' },
    { icon: 'ticket-outline', text: 'An **Op Pass** covers sharing, not syncing.' },
  ] satisfies SheetPoint[],
  confirm: SEE_PLANS,
  cancel: 'Not now',
} as const;
/**
 * Start sharing with no subscription or Op Pass: a sheet says so (the ⋯ sheet's own step, or `/team/plan-needed` from
 * Team and Missions), with See plans, which comes back and starts sharing once something is bought.
 */
export const SUBSCRIBE_TO_SHARE = {
  title: 'Sharing needs a plan or pass',
  points: (mission: string): SheetPoint[] => [
    { icon: 'star-outline', text: 'A **subscription** shares any of your missions.' },
    { icon: 'ticket-outline', text: 'An **Op Pass** shares one mission for 72 hours.' },
    { icon: 'check', tone: 'good', text: `**${mission} starts sharing** as soon as you have one.` },
  ],
  confirm: SEE_PLANS,
  cancel: 'Not now',
} as const;
/** Signed out, Sync to cloud first asks to sign in (as Start sharing does). */
export const SIGN_IN_TO_SYNC = {
  title: 'Sign in to sync',
  points: (mission: string): SheetPoint[] => [
    { icon: 'cloud-sync-outline', text: `Syncing ${mission} to the cloud **needs an account**.` },
    { icon: 'account-plus-outline', text: '**No account yet?** Create one, free, from Sign in.' },
    { icon: 'star-outline', text: 'Syncing then needs a **subscription**.' },
  ],
  confirm: 'Sign in',
  cancel: 'Not now',
};

/** Under a mission's ⋯ sheet's Start / End sharing, and its header for a mission only on this device. */
export const SHARE_CAPTION = {
  notStarted: 'Your team sees this map live once you start.',
  ended: 'Sharing ended. Start again to pick up where you left off.',
  stopped: 'Sharing stopped by itself. Start again to pick up where you left off.',
  live: 'Live',
  liveMore: ' · your team sees updates as they happen',
  local: 'Only on this device',
  synced: 'Synced to the cloud',
} as const;
export const HOST = 'Host';
/** "6/9" and " members", or "2" and " members" with no seats known. */
export const membersCount = (members: number, seats: number | null) => (seats === null ? `${members}` : `${members}/${seats}`);
export const membersWord = (members: number, seats: number | null) => ((seats ?? members) === 1 ? 'member' : 'members');
/** Read out: "You host, 6 of 9 members, full". */
export function membersLabel(host: string | null, members: number, seats: number | null): string {
  const who = host === null ? YOU_HOST : `${HOST} ${host}`;
  const count = seats === null ? `${members} ${members === 1 ? 'member' : 'members'}` : `${members} of ${seats} members`;
  return `${who}, ${count}${seats !== null && members >= seats ? ', full' : ''}`;
}
/** After the run tag: when it started, ended (and by whom) or stopped (and why, when the phone knows). `ago`: "7 h ago". */
export function runWhen(state: 'running' | 'ended' | 'stopped', ago: string, opts: { host: boolean; passRanOut?: boolean }): string {
  if (state === 'ended') return `${opts.host ? 'By you' : 'By its host'} · ${ago}`;
  if (state === 'stopped') return `${opts.passRanOut ? 'Op Pass ran out' : 'By itself'} · ${ago}`;
  return ago;
}
/** A card's last-opened mark. */
export const LAST_OPENED_TAG = 'Last';
