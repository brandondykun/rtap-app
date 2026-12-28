// Calls the staging API as a test user (AS: 1, 2, 3...), so a flow can have another person act through the server.
//   - runScript:
//       file: ../scripts/api.js
//       env: { ACTION: createMission, AS: "2", NAME: "Maestro Host", START: "true" }
// AS picks USER<n>_* (from .maestro/.env.local, passed in by scripts/e2e.sh). Each user signs in once
// per flow; the token is kept in output.token1 / output.token2, and renewed when the server says it has expired
// (access tokens last 15 minutes; a merged flow runs longer). Any answer other than 2xx fails the step.
// Results land on `output` (see each action). test-setup/ endpoints exist on staging only.

var base = API_URL.replace(/\/+$/, '') + '/api/v1/';
if (/\/\/api\.rtap\.app/.test(base)) throw new Error('api.js never runs against production');
var who = String(AS);
if (!/^[1-9]$/.test(who)) throw new Error('AS must be a test user number (got ' + who + ')');
// USER<n>_* come from TEST_ANDROID_<n>_* in .env.local (scripts/e2e.sh); a flow uses only the users it names.
function user(field) {
  try {
    return eval('USER' + who + '_' + field);
  } catch (e) {
    return null;
  }
}
// TARGET's values, for the throwaway-account actions (TARGET is a test user number, like AS).
function target(field) {
  if (typeof TARGET === 'undefined' || !/^[1-9]$/.test(String(TARGET))) throw new Error('TARGET must be a test user number');
  try {
    return eval('USER' + TARGET + '_' + field);
  } catch (e) {
    return null;
  }
}
var email = user('EMAIL');
var password = user('PASSWORD');
var callsign = user('CALLSIGN');
if (!email) throw new Error('No test user ' + who + ': set TEST_ANDROID_' + who + '_EMAIL, _PASSWORD and _CALLSIGN in .maestro/.env.local');

function send(method, path, body, token) {
  var headers = { 'Content-Type': 'application/json' };
  if (token) headers.Authorization = 'Bearer ' + token;
  var options = { headers: headers };
  if (body !== undefined) options.body = JSON.stringify(body);
  options.method = method;
  return http.request(base + path, options);
}

// A 2xx answer's body; any other answer fails the step.
function ok(res, method, path) {
  if (res.status < 200 || res.status >= 300) {
    throw new Error(method + ' ' + path + ' as user ' + who + ' answered ' + res.status + ': ' + res.body);
  }
  return res.body ? json(res.body) : {};
}

function call(method, path, body, token) {
  return ok(send(method, path, body, token), method, path);
}

function token() {
  var key = 'token' + who;
  if (!output[key]) {
    var signedIn = call('POST', 'auth/login/', { email: email, password: password });
    if (!signedIn.tokens || !signedIn.tokens.access) throw new Error('Sign-in as user ' + who + ' gave no access token');
    output[key] = signedIn.tokens.access;
  }
  return output[key];
}

// A request as this user. A 401 means the kept token expired: sign in again and send it once more.
function authed(method, path, body) {
  var res = send(method, path, body, token());
  if (res.status === 401) {
    output['token' + who] = null;
    res = send(method, path, body, token());
  }
  return res;
}

function as(method, path, body) {
  return ok(authed(method, path, body), method, path);
}

switch (ACTION) {
  case 'reset': // Back to a known state: no missions, invites or requests; current Terms agreed; the account's callsign
    // from .env.local, with no name or rank (a flow that changed them and failed part way leaves nothing behind).
    as('POST', 'test-setup/reset/', {});
    as('PATCH', 'me/', { preferred_callsign: callsign, first_name: '', last_name: '', rank: '' });
    break;
  case 'signInLink': // → output.signInLink: the app's sign-in link (subflows/sign-in-by-link.yaml), holding the refresh
    // token of a sign-in of its own (not this script's session, which a sign-out on the device would end); the app trades
    // it for a pair and reads me/. Only the token: iOS cuts a link off at about 2048 characters.
    var session = call('POST', 'auth/login/', { email: email, password: password, device_label: 'Maestro test' });
    if (!session.tokens || !session.tokens.refresh) throw new Error('Sign-in as user ' + who + ' gave no session');
    var scheme = /\.dev$/.test(APP_ID) ? 'map-dev' : /\.preview$/.test(APP_ID) ? 'map-preview' : null;
    if (!scheme) throw new Error('No sign-in link for ' + APP_ID + ' (the store app never takes one)');
    output.signInLink = scheme + '://e2e-sign-in?refresh=' + session.tokens.refresh;
    break;
  case 'setAccountCallsign': // CALLSIGN (the account's; reset puts it back)
    as('PATCH', 'me/', { preferred_callsign: CALLSIGN });
    break;
  case 'setMissionCallsign': // MISSION_ID, CALLSIGN: this user's callsign in that mission only
    as('PATCH', 'missions/' + MISSION_ID + '/me/', { callsign: CALLSIGN });
    break;
  case 'startMission': // MISSION_ID (the host needs a plan: testPlan)
    as('POST', 'missions/' + MISSION_ID + '/start/', {});
    break;
  case 'makeIdle': // MISSION_ID: the host's running mission stops as if unused for 24 hours (staging dev endpoint)
    as('POST', 'missions/' + MISSION_ID + '/dev/idle/', {});
    break;
  case 'stopLocations': // MISSION_ID: the owner stops everyone's location sharing
    as('POST', 'missions/' + MISSION_ID + '/stop-locations/', {});
    break;
  case 'endMission': // MISSION_ID
    as('POST', 'missions/' + MISSION_ID + '/end/', {});
    break;
  case 'createMission': // NAME, START ("true" to start it running) → output.missionId, output.joinCode
    var mission = as('POST', 'test-setup/missions/', { name: NAME, start: String(START) === 'true' });
    output.missionId = mission.id;
    output.joinCode = mission.join_code;
    break;
  case 'myPublicId': // → output.publicId1 / output.publicId2
    output['publicId' + who] = as('GET', 'me/').public_id;
    break;
  case 'invite': // MISSION_ID, PUBLIC_ID → output.inviteId
    output.inviteId = as('POST', 'missions/' + MISSION_ID + '/invites/', { public_id: PUBLIC_ID }).id;
    break;
  case 'cancelInvite': // MISSION_ID, INVITE_ID (the host takes back a pending invite)
    as('DELETE', 'missions/' + MISSION_ID + '/invites/' + INVITE_ID + '/');
    break;
  case 'expectNoPendingInvites': // MISSION_ID: the host sees no pending invite (declined, cancelled or accepted)
    var pending = as('GET', 'missions/' + MISSION_ID + '/invites/');
    if (pending.length !== 0) throw new Error('Expected no pending invites, found ' + JSON.stringify(pending));
    break;
  case 'acceptInvite': // INVITE_ID → output.missionId (joining through the API, for flows about what comes after)
    output.missionId = as('POST', 'invites/' + INVITE_ID + '/accept/', {}).mission_id;
    break;
  case 'pendingRequestId': // MISSION_ID → output.requestId: the one request waiting on the host
    var waiting = as('GET', 'missions/' + MISSION_ID + '/join-requests/');
    if (waiting.length !== 1) throw new Error('Expected one waiting request, found ' + waiting.length);
    output.requestId = waiting[0].id;
    break;
  case 'declineRequest': // MISSION_ID, REQUEST_ID
    as('POST', 'missions/' + MISSION_ID + '/join-requests/' + REQUEST_ID + '/decline/', {});
    break;
  case 'removeMember': // MISSION_ID, PUBLIC_ID, FORCE ("true": the mission goes from their device too)
    as('POST', 'missions/' + MISSION_ID + '/members/' + PUBLIC_ID + '/remove/', { force: String(FORCE) === 'true' });
    break;
  case 'expectMember': // MISSION_ID, PUBLIC_ID, IS ("true" or "false"): whether they're an active member
    var ids = as('GET', 'missions/' + MISSION_ID + '/members/').map(function (m) { return m.public_id; });
    if ((ids.indexOf(PUBLIC_ID) >= 0) !== (String(IS) === 'true')) {
      throw new Error('Expected ' + PUBLIC_ID + (String(IS) === 'true' ? ' among ' : ' not among ') + 'the members: ' + ids.join(', '));
    }
    break;
  case 'expectEvent': // MISSION_ID, EVENT ("left", "removed", "force_removed"...), TARGET (public id): in Activity
    var page = as('GET', 'missions/' + MISSION_ID + '/events/');
    var events = page.results || page;
    var found = events.some(function (e) { return e.action === EVENT && e.target_public_id === TARGET; });
    if (!found) throw new Error('No ' + EVENT + ' event for ' + TARGET + ' in ' + JSON.stringify(events.map(function (e) { return e.action; })));
    break;
  case 'expectCallsignEvent': // MISSION_ID, TARGET, FROM, TO: Activity has "FROM is now TO here" for that member
    var log = as('GET', 'missions/' + MISSION_ID + '/events/');
    var changes = (log.results || log).filter(function (e) { return e.action === 'callsign_changed' && e.target_public_id === TARGET; });
    var hit = changes.some(function (e) {
      return e.subject_name.toUpperCase() === String(FROM).toUpperCase() && e.values.callsign.toUpperCase() === String(TO).toUpperCase();
    });
    if (!hit) throw new Error('No callsign change ' + FROM + ' → ' + TO + ' in ' + JSON.stringify(changes.map(function (e) { return [e.subject_name, e.values]; })));
    break;
  case 'expectJoinedAs': // MISSION_ID, TARGET, CALLSIGN: Activity's "joined" row for that member shows CALLSIGN
    var joinedLog = as('GET', 'missions/' + MISSION_ID + '/events/');
    var joins = (joinedLog.results || joinedLog).filter(function (e) { return e.action === 'joined' && e.target_public_id === TARGET; });
    if (!joins.some(function (e) { return e.subject_name.toUpperCase() === String(CALLSIGN).toUpperCase(); })) {
      throw new Error('No joined row as ' + CALLSIGN + ': ' + JSON.stringify(joins.map(function (e) { return e.subject_name; })));
    }
    break;
  case 'leave': // MISSION_ID, KEEP_COPY ("true" or "false"): this user leaves, as the app does
    var departure = 'xxxxxxxx-xxxx-4xxx-8xxx-xxxxxxxxxxxx'.replace(/x/g, function () { return Math.floor(Math.random() * 16).toString(16); });
    as('POST', 'missions/' + MISSION_ID + '/leave/', { token: departure, keep_copy: String(KEEP_COPY) === 'true' });
    break;
  case 'expectInvite': // NAME, IS ("true" or "false"): whether this user has a pending invite to that mission
    var mine = as('GET', 'invites/').filter(function (i) { return i.mission.name === NAME; });
    if ((mine.length > 0) !== (String(IS) === 'true')) throw new Error('Expected ' + (String(IS) === 'true' ? 'an' : 'no') + ' invite to ' + NAME + ' for user ' + who + ', found ' + mine.length);
    if (mine.length > 0) output.inviteId = mine[0].id;
    break;
  case 'declineInvite': // INVITE_ID
    as('POST', 'invites/' + INVITE_ID + '/decline/', {});
    break;
  case 'testPass': // PLAN: an unused test Op Pass on that plan (squad when unset)
    as('POST', 'subscriptions/test/pass/', { plan: typeof PLAN !== 'undefined' && PLAN ? String(PLAN) : 'squad' });
    break;
  case 'fillSeats': // MISSION_ID, PLAYERS: placeholder members until the mission has that many (host included)
    as('POST', 'missions/' + MISSION_ID + '/dev/seats/', { players: Number(PLAYERS) });
    break;
  case 'deleteMission': // MISSION_ID: the host deletes it, as the app does (a sync upload)
    as('POST', 'sync/upload/', { operations: [{ op: 'DELETE', type: 'missions', id: MISSION_ID }] });
    break;
  case 'membersCanAdd': // MISSION_ID, ON ("true" or "false")
    as('PATCH', 'missions/' + MISSION_ID + '/settings/', { members_can_invite: String(ON) === 'true' });
    break;
  case 'setNameAndRank': // FIRST, LAST, RANK (on the account)
    as('PATCH', 'me/', { first_name: FIRST, last_name: LAST, rank: RANK });
    break;
  case 'requestJoin': // CODE → output.requestId, output.requestMissionId
    var sent = as('POST', 'join-requests/', { code: CODE });
    output.requestId = sent.id;
    output.requestMissionId = sent.mission_id;
    break;
  case 'cancelRequest': // REQUEST_ID: this user takes back their own request to join
    as('DELETE', 'join-requests/' + REQUEST_ID + '/');
    break;
  case 'expectCodeRefused': // CODE: asking to join with it is refused as not valid (a code that was reset)
    var tried = authed('POST', 'join-requests/', { code: CODE });
    if (tried.status !== 404 || json(tried.body).code !== 'join_code_invalid') {
      throw new Error('Expected 404 join_code_invalid for code ' + CODE + ', got ' + tried.status + ': ' + tried.body);
    }
    break;
  case 'approve': // MISSION_ID, REQUEST_ID
    as('POST', 'missions/' + MISSION_ID + '/join-requests/' + REQUEST_ID + '/approve/', {});
    break;
  case 'publishLegal': // KINDS: "terms", "privacy" or "terms,privacy"
    as('POST', 'test-setup/legal/', { kinds: String(KINDS).split(',').map(function (k) { return k.trim(); }) });
    break;
  case 'testPlan': // A running test plan (PLAN: "squad"...; Battalion when unset) from the staging test endpoint
    as('POST', 'subscriptions/test/', { plan: typeof PLAN !== 'undefined' && PLAN ? String(PLAN) : 'battalion' });
    break;
  case 'endPlan': // This user's test plan ends now (the store's lapse, for a flow)
    as('DELETE', 'subscriptions/test/');
    break;
  case 'endPass': // SECONDS (0 when unset): this user's test Op Passes in use run out that far ahead, as if their 72 hours were up then
    as('POST', 'test-setup/passes/end/', { seconds: typeof SECONDS !== 'undefined' && SECONDS ? Number(SECONDS) : 0 });
    break;
  case 'setLimit': // LIMIT: the site's hosted-missions limit (reset puts it back to 100)
    as('PATCH', 'test-setup/limits/', { max_hosted_missions: Number(LIMIT) });
    break;
  case 'sweep': // GRACE (days, 0 when unset): the daily sweep on this user's missions; 30 stamps only
    as('POST', 'missions/dev/sweep/?grace_days=' + (typeof GRACE !== 'undefined' && GRACE ? Number(GRACE) : 0), {});
    break;
  case 'deleteAccount': // This user deletes their own account, as Account does (restorable for 30 days)
    as('POST', 'me/delete/', { password: password });
    break;
  case 'agreements': // TARGET (optional, a throwaway account) → output.agreements: how often it (or this user) agreed to the current Terms
    var whose = typeof TARGET !== 'undefined' && TARGET ? '?email=' + encodeURIComponent(target('EMAIL')) : '';
    output.agreements = as('GET', 'test-setup/agreements/' + whose).count;
    break;
  case 'expectTermsNeeded': // The server refuses this user's new requests (a sync pass) until they agree.
    var refused = authed('POST', 'sync/token/', {});
    if (refused.status !== 403 || json(refused.body).code !== 'terms_needed') {
      throw new Error('Expected 403 terms_needed for user ' + who + ', got ' + refused.status + ': ' + refused.body);
    }
    break;
  case 'checkAgreed': // → output.agreed: whether the server takes this user's requests (agreed to the current Terms)
    output.agreed = authed('POST', 'sync/token/', {}).status === 200;
    break;
  case 'syncPass': // A new sync pass for this user (fails while the account is behind on the Terms).
    as('POST', 'sync/token/', {});
    break;
  case 'wait': // SECONDS: lets that long pass (Maestro has no sleep), for a flow showing something does NOT arrive by itself
    var waitUntil = Date.now() + Number(SECONDS) * 1000;
    while (Date.now() < waitUntil) call('GET', 'health/');
    break;
  case 'missionId': // NAME → output.missionId: this user's own mission of that name on the server
    var named = as('GET', 'test-setup/missions/').filter(function (m) { return m.name === NAME; });
    if (named.length !== 1) throw new Error('Expected one mission named ' + NAME + ' for user ' + who + ', found ' + named.length);
    output.missionId = named[0].id;
    break;
  case 'quietRequest': // MISSION_ID: this user asks to join without moving anyone's inbox stamp, so only Team's pull
    // to refresh shows it
    output.requestId = as('POST', 'test-setup/quiet-request/', { mission_id: MISSION_ID }).id;
    break;
  case 'expectOnServer': // NAMES: this user's missions on the server, exactly ("Alpha,Bravo"; "" for none)
    var onServer = as('GET', 'test-setup/missions/').map(function (m) { return m.name; });
    var wanted = String(NAMES).split(',').map(function (n) { return n.trim(); }).filter(Boolean).sort();
    if (onServer.join('|') !== wanted.join('|')) {
      throw new Error('Expected ' + (wanted.length ? wanted.join(', ') : 'no missions') + ' on the server for user ' + who + ', found ' + (onServer.join(', ') || 'none'));
    }
    break;
  case 'expectAccountCallsign': // CALLSIGN: the account's callsign on the server (asked a few times: the app sends it)
    var onAccount = null;
    for (var tries = 0; tries < 10 && onAccount !== CALLSIGN; tries++) onAccount = as('GET', 'me/').preferred_callsign;
    if (onAccount !== CALLSIGN) throw new Error('Expected the account callsign ' + CALLSIGN + ' for user ' + who + ', found ' + onAccount);
    break;
  case 'sendPosition': // MISSION_ID, optional LAT and LON (default near Washington) and SOURCE ("live", map open, the
    // default; or "background"): this user's device sends a position there, as the app does
    if (typeof SOURCE !== 'undefined' && SOURCE !== '' && SOURCE !== 'live' && SOURCE !== 'background') throw new Error('SOURCE must be live or background');
    as('POST', 'missions/' + MISSION_ID + '/position/', {
      lat: typeof LAT !== 'undefined' && LAT !== '' ? Number(LAT) : 38.9,
      lon: typeof LON !== 'undefined' && LON !== '' ? Number(LON) : -77.03,
      heading: 90,
      accuracy: 5,
      at: Date.now(),
      source: typeof SOURCE === 'undefined' || SOURCE === '' ? 'live' : String(SOURCE),
    });
    break;
  case 'stopPosition': // MISSION_ID: this user turns Your location off there, as the app does
    as('DELETE', 'missions/' + MISSION_ID + '/position/');
    break;
  case 'addPoints': // MISSION_ID, COUNT: this user adds that many points there in one upload ("Maestro P001"...)
    var at = Date.now();
    var ops = [];
    for (var n = 1; n <= Number(COUNT); n++) {
      var pointId = 'xxxxxxxx-xxxx-4xxx-8xxx-xxxxxxxxxxxx'.replace(/x/g, function () { return Math.floor(Math.random() * 16).toString(16); });
      ops.push({
        op: 'PUT', type: 'map_items', id: pointId,
        data: { mission_id: MISSION_ID, kind: 'point', geometry: JSON.stringify({ type: 'Point', coordinates: [-77.03 + n * 0.0005, 38.9] }), sidc: 'GFSPPY--------X', name: 'Maestro P' + ('00' + n).slice(-3), created_at: at, updated_at: at },
      });
    }
    as('POST', 'sync/upload/', { operations: ops });
    break;
  case 'addPoint': // MISSION_ID, NAME: this user adds a casualty collection point there, as the app does (a sync upload)
    var now = Date.now();
    var itemId = 'xxxxxxxx-xxxx-4xxx-8xxx-xxxxxxxxxxxx'.replace(/x/g, function () { return Math.floor(Math.random() * 16).toString(16); });
    as('POST', 'sync/upload/', {
      operations: [{
        op: 'PUT', type: 'map_items', id: itemId,
        data: { mission_id: MISSION_ID, kind: 'point', geometry: JSON.stringify({ type: 'Point', coordinates: [-77.03, 38.9] }), sidc: 'GFSPPY--------X', name: NAME, created_at: now, updated_at: now },
      }],
    });
    break;
  case 'signOutElsewhere': // Every other session of this user ends (the password is changed and straight back, as from
    // another device), so the device under test is signed out. Both changes are one step, so the password always comes back.
    var other = password + 'Tmp7!';
    as('POST', 'me/change-password/', { current_password: password, new_password: other });
    as('POST', 'me/change-password/', { current_password: other, new_password: password });
    break;
  case 'agreeTerms': // This user agrees to the current Terms and Privacy Policy, as the app's Agree does
    as('POST', 'me/agree-terms/', { terms: call('GET', 'legal/terms/').version, privacy: call('GET', 'legal/privacy/').version });
    break;
  // Throwaway accounts (staging test-setup/): run AS "1"; TARGET is the test user number the call is about (4 or 5).
  case 'freshAccount': // TARGET, CONFIRMED / AGREED ("false" for not confirmed / no Terms agreement): that account made new (any old one purged), with
    // its password and callsign from .env.local, current Terms agreed → output.publicId<TARGET>
    var fresh = as('POST', 'test-setup/accounts/', {
      email: target('EMAIL'), password: target('PASSWORD'), callsign: target('CALLSIGN') || 'MAESTRO 4',
      confirmed: !(typeof CONFIRMED !== 'undefined' && String(CONFIRMED) === 'false'),
      agreed: !(typeof AGREED !== 'undefined' && String(AGREED) === 'false'),
    });
    output['publicId' + TARGET] = fresh.public_id;
    break;
  case 'purgeAccount': // TARGET: that account deleted completely (nothing if there is none)
    as('DELETE', 'test-setup/accounts/?email=' + encodeURIComponent(target('EMAIL')));
    break;
  case 'emailCode': // TARGET, PURPOSE ("confirm_email" or "reset_password"): stands in for the inbox. The code the app just
    // asked for is swapped for a new one → output.code, and output.wrongCode (six digits that aren't it)
    output.code = as('POST', 'test-setup/email-code/', { email: target('EMAIL'), purpose: String(PURPOSE) }).code;
    output.wrongCode = output.code === '000000' ? '111111' : '000000';
    break;
  case 'signIn': // This user signs in here (a second device on the account); the token is kept for expectSignedOut
    token();
    break;
  case 'expectSignedOut': // This user's sign-in from signIn no longer works (its session was ended)
    var me = send('GET', 'me/', undefined, output['token' + who]);
    if (me.status !== 401) throw new Error('Expected user ' + who + "'s other sign-in to be ended, got " + me.status);
    break;
  case 'resetCode': // MISSION_ID: the host resets the mission code, as Team's Reset code does → output.joinCode (the new one)
    output.joinCode = as('POST', 'missions/' + MISSION_ID + '/join-code/reset/', {}).code;
    break;
  case 'expectPositions': // MISSION_ID, PUBLIC_IDS ("" for nobody), optional SECONDS: exactly who the server shows on that
    // mission's live map (asked several times: a position takes a moment to arrive or go; with SECONDS, asked for at
    // least that long, for an app retrying on its backoff)
    var expected = String(PUBLIC_IDS).split(',').map(function (p) { return p.trim(); }).filter(Boolean).sort().join(',');
    var shown = null;
    var until = Date.now() + (typeof SECONDS !== 'undefined' && SECONDS !== '' ? Number(SECONDS) * 1000 : 0);
    for (var attempt = 0; (attempt < 30 || Date.now() < until) && shown !== expected; attempt++) {
      shown = as('GET', 'test-setup/missions/' + MISSION_ID + '/positions/').map(function (p) { return p.public_id; }).sort().join(',');
    }
    if (shown !== expected) throw new Error('Expected live positions for ' + (expected || 'nobody') + ', the server shows ' + (shown || 'nobody'));
    break;
  default:
    throw new Error('Unknown ACTION ' + ACTION);
}
