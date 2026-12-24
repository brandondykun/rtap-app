import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';

import { checksOf } from './e2e-coverage.mjs';

const flow = (body) => `appId: x\nname: T\n---\n${body}`;
const script = fileURLToPath(new URL('./e2e-coverage.mjs', import.meta.url));

test('assertVisible and extendedWaitUntil are checks; a timeout does not change one', () => {
  const a = checksOf(flow('- assertVisible: "Easting"\n- extendedWaitUntil:\n    visible:\n      id: "x"\n    timeout: 5000\n'));
  const b = checksOf(flow('- extendedWaitUntil:\n    visible:\n      id: "x"\n    timeout: 20000\n'));
  assert.equal(a.length, 2);
  assert.equal(a[1], b[0]);
});

test('a plain text check and the same check as a map are equal', () => {
  const a = checksOf(flow('- assertVisible: "A"\n'));
  const b = checksOf(flow('- assertVisible:\n    text: "A"\n'));
  assert.deepEqual(a, b);
});

test('taps and api.js actions that are not expectations are not checks; an expectation is, with its env but AS', () => {
  const none = checksOf(flow('- tapOn: "Save"\n- runScript:\n    file: ../scripts/api.js\n    env: { ACTION: reset, AS: "1" }\n'));
  assert.deepEqual(none, []);
  const one = checksOf(flow('- runScript:\n    file: ../scripts/api.js\n    env: { ACTION: expectPositions, AS: "2", PUBLIC_IDS: "" }\n'));
  assert.equal(one.length, 1);
  assert.match(one[0], /expectPositions/);
  assert.match(one[0], /PUBLIC_IDS/);
  assert.doesNotMatch(one[0], /"AS"/);
});

test('checks inside runFlow, repeat and retry blocks count; a subflow file does not', () => {
  const c = checksOf(
    flow(
      '- runFlow:\n    when:\n      platform: Android\n    commands:\n      - assertVisible: "In"\n' +
        '- retry:\n    maxRetries: 3\n    commands:\n      - assertTrue: ${output.ok}\n' +
        '- runFlow: ../subflows/open-menu.yaml\n',
    ),
  );
  assert.equal(c.length, 2);
});

test('CLI: an old check missing from the new flow fails and is printed; allowed, it passes', () => {
  const dir = mkdtempSync(join(tmpdir(), 'cov-'));
  const old = join(dir, '04-old.yaml');
  const merged = join(dir, 'm02-new.yaml');
  const allow = join(dir, 'allow.txt');
  writeFileSync(old, flow('- assertVisible: "Kept"\n- assertVisible: "Lost"\n'));
  writeFileSync(merged, flow('- assertVisible: "Kept"\n'));
  const run = (...args) => {
    try {
      return { code: 0, out: execFileSync('node', [script, '--old-files', old, '--new', merged, ...args], { encoding: 'utf8' }) };
    } catch (e) {
      return { code: e.status, out: e.stdout };
    }
  };
  const missing = run();
  assert.equal(missing.code, 1);
  assert.match(missing.out, /04: .*Lost/);
  assert.doesNotMatch(missing.out, /Kept/);
  const line = checksOf(flow('- assertVisible: "Lost"\n'))[0];
  writeFileSync(allow, `${line}  # moved to jest\n`);
  assert.equal(run('--allow', allow).code, 0);
});

test('CLI: a check two old flows each have, kept once in the merged flow, is missing one copy', () => {
  const dir = mkdtempSync(join(tmpdir(), 'cov-'));
  const a = join(dir, '68-a.yaml');
  const b = join(dir, '69-b.yaml');
  const merged = join(dir, 'm20-new.yaml');
  writeFileSync(a, flow('- assertVisible: "TEAM"\n'));
  writeFileSync(b, flow('- assertVisible: "TEAM"\n'));
  writeFileSync(merged, flow('- assertVisible: "TEAM"\n'));
  let code = 0;
  let out = '';
  try {
    out = execFileSync('node', [script, '--old-files', `${a},${b}`, '--new', merged], { encoding: 'utf8' });
  } catch (e) {
    code = e.status;
    out = e.stdout;
  }
  assert.equal(code, 1);
  assert.match(out, /TEAM.*1 of 2/);
});
