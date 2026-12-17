// Calls the staging API as test user 1 or 2, so a flow can have the second person act through the server.
//   - runScript:
//       file: ../scripts/api.js
//       env: { ACTION: createMission, AS: "2", NAME: "Maestro Host", START: "true" }
// AS picks USER1_* or USER2_* (from .maestro/.env.local, passed in by scripts/e2e.sh). Each user signs in once
// per flow; the token is kept in output.token1 / output.token2. Any answer other than 2xx fails the step.
// Results land on `output` (see each action). test-setup/ endpoints exist on staging only.

var base = API_URL.replace(/\/+$/, '') + '/api/v1/';
if (/\/\/api\.rtap\.app/.test(base)) throw new Error('api.js never runs against production');
var who = String(AS);
var email = who === '1' ? USER1_EMAIL : who === '2' ? USER2_EMAIL : null;
var password = who === '1' ? USER1_PASSWORD : who === '2' ? USER2_PASSWORD : null;
if (!email) throw new Error('AS must be 1 or 2 (got ' + who + ')');

function send(method, path, body, token) {
  var headers = { 'Content-Type': 'application/json' };
  if (token) headers.Authorization = 'Bearer ' + token;
  var options = { headers: headers };
  if (body !== undefined) options.body = JSON.stringify(body);
  return method === 'GET' ? http.get(base + path, options) : http.post(base + path, options);
}

function call(method, path, body, token) {
  var res = send(method, path, body, token);
  if (res.status < 200 || res.status >= 300) {
    throw new Error(method + ' ' + path + ' as user ' + who + ' answered ' + res.status + ': ' + res.body);
  }
  return res.body ? json(res.body) : {};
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

function as(method, path, body) {
  return call(method, path, body, token());
}

switch (ACTION) {
  case 'reset': // Back to a known state: no missions, invites or requests; current Terms agreed.
    as('POST', 'test-setup/reset/', {});
    break;
  case 'createMission': // NAME, START ("true" to start it running) → output.missionId, output.joinCode
    var mission = as('POST', 'test-setup/missions/', { name: NAME, start: String(START) === 'true' });
    output.missionId = mission.id;
    output.joinCode = mission.join_code;
    break;
  case 'myPublicId': // → output.publicId1 / output.publicId2
    output['publicId' + who] = as('GET', 'me/').public_id;
    break;
  case 'invite': // MISSION_ID, PUBLIC_ID
    as('POST', 'missions/' + MISSION_ID + '/invites/', { public_id: PUBLIC_ID });
    break;
  case 'requestJoin': // CODE → output.requestId
    output.requestId = as('POST', 'join-requests/', { code: CODE }).id;
    break;
  case 'approve': // MISSION_ID, REQUEST_ID
    as('POST', 'missions/' + MISSION_ID + '/join-requests/' + REQUEST_ID + '/approve/', {});
    break;
  case 'publishLegal': // KINDS: "terms", "privacy" or "terms,privacy"
    as('POST', 'test-setup/legal/', { kinds: String(KINDS).split(',').map(function (k) { return k.trim(); }) });
    break;
  case 'testPlan': // A running Battalion plan from the staging test endpoint, so this user can share missions.
    as('POST', 'subscriptions/test/', { plan: 'battalion' });
    break;
  case 'expectTermsNeeded': // The server refuses this user's new requests (a sync pass) until they agree.
    var refused = send('POST', 'sync/token/', {}, token());
    if (refused.status !== 403 || json(refused.body).code !== 'terms_needed') {
      throw new Error('Expected 403 terms_needed for user ' + who + ', got ' + refused.status + ': ' + refused.body);
    }
    break;
  case 'syncPass': // A new sync pass for this user (fails while the account is behind on the Terms).
    as('POST', 'sync/token/', {});
    break;
  default:
    throw new Error('Unknown ACTION ' + ACTION);
}
