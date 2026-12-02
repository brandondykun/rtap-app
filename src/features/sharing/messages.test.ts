import {
  CALLSIGN_REQUIRED,
  END_CONFIRM,
  END_SHARING,
  ENDING,
  hasAppCopy,
  notRunningLine,
  RUN_TAG,
  runWhen,
  sharingMessage,
  START_SHARING,
  type SharingAction,
} from './messages';

const err = (code: string, extra: { waitSeconds?: number } = {}) => ({ code, message: `server detail for ${code}`, ...extra });

describe('sharingMessage: app copy for every code, saying what happened and what to do next', () => {
  it.each<[string, string]>([
    ['offline', "You're offline, so nothing was sent. Connect to the internet, then try again."],
    ['unavailable', "Sharing isn't available in this version of RTAP. Update the app to share missions."],
    ['unknown', 'Something went wrong on the server, so it didn\'t go through. Wait a moment, then try again.'],
    ['sharing_disabled', "Sharing is switched off for now, so it didn't go through. Your missions still work on this device; try again later."],
    ['mission_full', 'This mission is full. Someone has to leave or be removed first, then try again.'],
    ['mission_not_running', "This mission isn't being shared. Its host needs to start sharing it; then try again."],
    ['no_entitlement', 'Sharing a mission needs a subscription or an Op Pass, and this account has neither. Get one in Plans, then try again. Your missions still work on this device.'],
    ['other_mission_running', 'Another of your missions is already being shared, and you can share one mission at a time. End sharing it, then try again.'],
    ['over_seat_cap', "This mission has more members than your plan allows, so it didn't start. Remove someone or upgrade, then try again."],
    ['needs_fixing', "Some of this mission's changes can't be shared as they are. Fix the problems in Activity, then try again."],
    ['not_uploaded', "This mission is still uploading, so it hasn't started. Stay connected until it has uploaded, then try again."],
    ['join_code_invalid', "That code doesn't work; its host may have reset it. Ask them for the mission's current code."],
    ['already_member', "They're already in this mission, so there's nothing else to do."],
    ['already_requested', "You've already asked to join that mission. Wait for an answer; your request shows under Joined on Missions."],
    ['not_allowed_to_invite', 'Only the owner can invite or approve people in this mission right now. Ask the owner, or ask them to turn on Members can add people.'],
    ['callsign_required', CALLSIGN_REQUIRED],
    ['not_mission_owner', "Only the mission's owner can do that. Ask the owner to do it."],
    ['user_not_found', 'No account has that ID. Check it with your teammate, then try again.'],
    ['cannot_invite_self', "That's your own ID. Scan or type your teammate's ID instead."],
    ['already_invited', 'They already have an invite to this mission. Ask them to accept it on their Missions list.'],
    ['owner_cannot_leave', "You own this mission, so you can't leave it. Delete it from your Missions list instead."],
    ['not_authenticated', 'Your sign-in has ended on this device. Sign in again, then try again.'],
    ['session_revoked', 'Your sign-in has ended on this device. Sign in again, then try again.'],
    ['token_invalid', 'Your sign-in has ended on this device. Sign in again, then try again.'],
    ['account_disabled', "This account has been disabled, so it can't share. Contact support if you think that's a mistake."],
    ['account_pending_deletion', "This account is set to be deleted, so it can't share. Sign in again and keep the account, then try again."],
    ['email_not_confirmed', "Your email isn't confirmed yet, so you can't share. Enter the code we emailed you, then try again."],
    [
      'not_found',
      "This mission isn't shared with you any more: it was deleted, or you're no longer in it. Your Missions list catches up when it syncs.",
    ],
  ])('%s', (code, expected) => {
    expect(hasAppCopy(code)).toBe(true);
    expect(sharingMessage(err(code))).toBe(expected);
  });

  it('the exact callsign copy', () => {
    expect(CALLSIGN_REQUIRED).toBe('Set a callsign so your team can see who you are');
  });

  it('rate_limited says how long to wait', () => {
    expect(sharingMessage(err('rate_limited', { waitSeconds: 30 }))).toBe('Too many tries in a short time. Wait 30 seconds, then try again.');
    expect(sharingMessage(err('rate_limited', { waitSeconds: 1 }))).toBe('Too many tries in a short time. Wait 1 second, then try again.');
    expect(sharingMessage(err('rate_limited', { waitSeconds: 300 }))).toBe('Too many tries in a short time. Wait 5 minutes, then try again.');
    expect(sharingMessage(err('rate_limited'))).toBe('Too many tries in a short time. Wait a minute, then try again.');
  });

  it('a code without app copy gets a general line with a next step (never the bare server line)', () => {
    for (const code of ['permission_denied', 'invalid', 'something_new']) {
      expect(hasAppCopy(code)).toBe(false);
      expect(sharingMessage(err(code))).toBe("RTAP couldn't do that. Update the app, then try again.");
    }
    expect(sharingMessage(err('invalid'), 'acceptInvite')).toBe("RTAP couldn't do that. Update the app, then tap Accept again.");
  });
});

describe('sharingMessage: the next step names the button for each action', () => {
  it.each<[SharingAction, string]>([
    ['invite', "You're offline, so nothing was sent. Connect to the internet, then send the invite again."],
    ['join', "You're offline, so nothing was sent. Connect to the internet, then scan the code again."],
    ['acceptInvite', "You're offline, so nothing was sent. Connect to the internet, then tap Accept again."],
    ['approve', "You're offline, so nothing was sent. Connect to the internet, then tap Approve again."],
    ['resetCode', "You're offline, so nothing was sent. Connect to the internet, then tap Reset again."],
    ['leave', "You're offline, so nothing was sent. Connect to the internet, then tap Leave again."],
    ['loadTeam', "You're offline. Connect to the internet, then tap Try again."],
  ])('offline, %s', (action, expected) => {
    expect(sharingMessage(err('offline'), action)).toBe(expected);
  });

  it.each<[string, SharingAction, string]>([
    ['mission_full', 'approve', "This mission is full, so they weren't added. Remove someone, or upgrade the host's plan, then tap Approve again."],
    ['mission_full', 'join', "That mission is full, so you couldn't join. Ask its host to make room, then scan the code again."],
    ['mission_full', 'acceptInvite', "That mission is full, so you couldn't join. Ask its host to make room, then tap Accept again."],
    ['mission_not_running', 'approve', "This mission isn't being shared, so they weren't added. Its host needs to start sharing it; then tap Approve again."],
    ['mission_not_running', 'acceptInvite', "That mission isn't being shared right now, so you couldn't join. Ask its host to start sharing it, then tap Accept again."],
    ['no_entitlement', 'start', 'Sharing a mission needs a subscription or an Op Pass, and this account has neither. Get one in Plans, then tap Start sharing again. Your missions still work on this device.'],
    ['already_member', 'invite', "They're already in this mission, so there's nothing to send."],
    ['already_member', 'approve', "They're already in this mission, so there's nothing to approve."],
    ['already_member', 'join', "You're already in that mission. It shows on your Missions list once it syncs."],
    ['not_mission_owner', 'cancelInvite', "Only the person who sent this invite or the mission's owner can cancel it. Ask one of them to."],
    ['not_found', 'acceptInvite', 'That invite is no longer open: it was cancelled or already answered. The list is up to date now.'],
    ['not_found', 'declineInvite', 'That invite is no longer open: it was cancelled or already answered. The list is up to date now.'],
    ['not_found', 'cancelRequest', 'That request is already gone. The list is up to date now.'],
    ['not_found', 'approve', 'That request is no longer waiting: it was withdrawn or already answered. The list is up to date now.'],
    ['not_found', 'declineRequest', 'That request is no longer waiting: it was withdrawn or already answered. The list is up to date now.'],
    ['not_found', 'cancelInvite', 'That invite is already gone: it was answered or cancelled. The list is up to date now.'],
    ['not_found', 'remove', "They're no longer in this mission. There's nothing else to do."],
  ])('%s, %s', (code, action, expected) => {
    expect(sharingMessage(err(code), action)).toBe(expected);
  });
});

describe('sharingMessage: what the server said, in the line', () => {
  it('names the running mission, and gives the players and seats', () => {
    expect(sharingMessage({ code: 'other_mission_running', message: '', data: { name: 'Op Alpha' } }, 'start')).toBe(
      '"Op Alpha" is already being shared, and you can share one mission at a time. End sharing it, then tap Start sharing again.',
    );
    expect(sharingMessage({ code: 'over_seat_cap', message: '', data: { players: 10, seats: 9 } }, 'start')).toBe(
      "This mission has more members than your plan allows, so it didn't start. It has 10 members and your plan allows 9. Remove someone or upgrade, then tap Start sharing again.",
    );
    // The same cap for Start sharing and Sync to cloud.
    for (const action of ['start', 'sync'] as const) {
      expect(sharingMessage({ code: 'mission_limit', message: '', data: { limit: 100 } }, action)).toBe('Max missions in the cloud reached. Delete an old mission, then try again.');
    }
    expect(sharingMessage({ code: 'mission_full', message: '', data: { players: 9, seats: 9 } }, 'acceptInvite')).toBe(
      "That mission is full (9 of 9 members), so you couldn't join. Ask its host to make room, then tap Accept again.",
    );
  });
});

it('Sync to cloud and Keep on this device only: what happened, and what to do next', () => {
  expect(sharingMessage({ code: 'no_subscription', message: '' }, 'sync')).toBe(
    "Syncing a mission to your other devices needs a subscription; an Op Pass doesn't cover it. Get one in Plans, then tap Sync to cloud again.",
  );
  expect(sharingMessage({ code: 'not_uploaded', message: '' }, 'sync')).toBe(
    "This mission is still uploading. Stay connected: it's on your other devices once it has uploaded.",
  );
  expect(sharingMessage({ code: 'email_not_confirmed', message: '' }, 'sync')).toBe(
    "Your email isn't confirmed yet, so you can't sync. Enter the code we emailed you, then tap Sync to cloud again.",
  );
  expect(sharingMessage({ code: 'mission_shared', message: 'server text' }, 'keepOnDevice')).toBe(
    "It's shared with your team now, so it stays in the cloud. End sharing on Team first if you want it only on this device.",
  );
  expect(sharingMessage({ code: 'mission_shared', message: '', data: { name: 'Op Iron' } }, 'keepOnDevice')).toBe(
    'Op Iron is shared with your team now, so it stays in the cloud. End sharing on Team first if you want it only on this device.',
  );
  expect(sharingMessage({ code: 'offline', message: '' }, 'keepOnDevice')).toBe(
    "You're offline, so nothing was sent. Connect to the internet, then tap Keep on device again.",
  );
});

it('op_pass_needed: a pass is only used when picked, and Start again offers it', () => {
  expect(sharingMessage({ code: 'op_pass_needed', message: '' }, 'start')).toBe(
    'Only one of your Op Passes covers this mission, and a pass is only used when you pick it. Tap Start sharing again to pick one: its 72 hours start then.',
  );
});

describe('the words for sharing, everywhere', () => {
  it('LIVE while it shares, ENDED when someone ended it, STOPPED when it stopped by itself; End sharing ends it', () => {
    expect(RUN_TAG).toEqual({ running: 'Live', not_started: 'Not started', ended: 'Ended', stopped: 'Stopped' });
    expect(START_SHARING).toBe('Start sharing');
    expect(END_SHARING).toBe('End sharing');
    expect(END_CONFIRM).toMatchObject({ title: 'End sharing?', confirm: 'End sharing' });
    expect(ENDING).toBe('Ending…');
    expect(runWhen('ended', '2 h ago', { host: true })).toBe('By you · 2 h ago');
    expect(runWhen('ended', '2 h ago', { host: false })).toBe('By its host · 2 h ago');
    expect(runWhen('stopped', '2 h ago', { host: false })).toBe('By itself · 2 h ago');
    expect(runWhen('stopped', '2 h ago', { host: true, passRanOut: true })).toBe('Op Pass ran out · 2 h ago');
  });

  it('says "stop" only for stopping by itself: never for what a host does', () => {
    const hostWords = [END_SHARING, END_CONFIRM.title, END_CONFIRM.confirm, ENDING, notRunningLine('ended', true), notRunningLine('ended', false)];
    for (const text of hostWords) expect(text).not.toMatch(/stop/i);
    for (const state of ['stopped', 'idle'] as const) expect(notRunningLine(state, true)).toMatch(/Stopped by itself/);
  });
});
