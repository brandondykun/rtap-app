// Tests for .maestro/scripts/api.js, run as Maestro runs it: one script with Maestro's globals (http, json, output, env).
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import vm from 'node:vm';

const source = readFileSync(new URL('../.maestro/scripts/api.js', import.meta.url), 'utf8');

/** Runs api.js once against a fake server: `answer(method, path, token)` gives { status, body } (body an object). */
function run(env, output, answer) {
  const calls = [];
  const http = {
    request(url, options) {
      const path = url.replace(/^.*\/api\/v1\//, '');
      const auth = options.headers.Authorization;
      const token = auth ? auth.replace('Bearer ', '') : null;
      calls.push({ method: options.method, path, token });
      const { status, body } = answer(options.method, path, token);
      return { status, body: body === undefined ? '' : JSON.stringify(body) };
    },
  };
  const context = { API_URL: 'https://staging.example/', AS: '2', USER2_EMAIL: 'two@example.test', USER2_PASSWORD: 'pw', USER2_CALLSIGN: 'TWO', http, json: JSON.parse, output, ...env };
  vm.runInNewContext(source, context);
  return calls;
}

// A merged flow can run past the server's 15-minute access token; the user's kept token then answers 401.
test('signs in again and retries once when the kept token has expired', () => {
  const output = { token2: 'old' };
  const calls = run({ ACTION: 'testPlan' }, output, (method, path, token) => {
    if (path === 'auth/login/') return { status: 200, body: { tokens: { access: 'new' } } };
    if (token === 'old') return { status: 401, body: { code: 'token_invalid', detail: 'The token is invalid or expired.' } };
    return { status: 201, body: {} };
  });
  assert.equal(output.token2, 'new');
  assert.deepEqual(
    calls.map((c) => `${c.method} ${c.path} ${c.token}`),
    ['POST subscriptions/test/ old', 'POST auth/login/ null', 'POST subscriptions/test/ new'],
  );
});

test('a 401 with a fresh token still fails the step (no endless retry)', () => {
  const output = {};
  assert.throws(
    () =>
      run({ ACTION: 'testPlan' }, output, (method, path) =>
        path === 'auth/login/' ? { status: 200, body: { tokens: { access: 'new' } } } : { status: 401, body: { code: 'token_invalid' } },
      ),
    /answered 401/,
  );
});

test('an expected refusal is checked with a fresh token too', () => {
  const output = { token2: 'old' };
  run({ ACTION: 'expectTermsNeeded' }, output, (method, path, token) => {
    if (path === 'auth/login/') return { status: 200, body: { tokens: { access: 'new' } } };
    if (token === 'old') return { status: 401, body: { code: 'token_invalid' } };
    return { status: 403, body: { code: 'terms_needed' } };
  });
  assert.equal(output.token2, 'new');
});
