import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';

import { timeRun } from './e2e-timing.mjs';

const step = (name, depth, duration, source) => ({
  command: { [name]: source ? { sourceDescription: source } : {} },
  metadata: { depth, duration, status: 'COMPLETED' },
});

function fixture() {
  const dir = mkdtempSync(join(tmpdir(), 'timing-'));
  const flowA = [
    step('runFlowCommand', 0, 60_000, '../subflows/fresh-signed-out.yaml'),
    step('launchAppCommand', 1, 10_000),
    // Nested inside the setup: counted once, as setup.
    step('runFlowCommand', 1, 50_000, 'take-update.yaml'),
    step('tapOnElement', 2, 50_000),
    step('runFlowCommand', 0, 20_000, '../subflows/section-reset-signed-in.yaml'),
    step('runScriptCommand', 1, 20_000),
    step('tapOnElement', 0, 5_000),
    step('assertConditionCommand', 0, 130_000),
  ];
  const flowB = [step('runFlowCommand', 0, 30_000, '../subflows/sign-in-user1.yaml'), step('inputTextCommand', 1, 30_000), step('tapOnElement', 0, 10_000)];
  for (const [name, cmds] of [
    ['Flow A', flowA],
    ['Flow B', flowB],
  ]) {
    mkdirSync(join(dir, 'run', name), { recursive: true });
    writeFileSync(join(dir, 'run', name, 'commands.json'), JSON.stringify(cmds));
  }
  writeFileSync(join(dir, 'out.txt'), '[Passed] Flow A (5m 0s)\n[Failed] Flow B (1m 10s) (Assertion is false)\n');
  return { run: join(dir, 'run'), out: join(dir, 'out.txt') };
}

test('splits each flow into setup, resets, steps and Maestro overhead', () => {
  const { run, out } = fixture();
  const r = timeRun(run, out);
  const a = r.flows.find((f) => f.name === 'Flow A');
  assert.equal(a.wall, 300);
  assert.equal(a.setup, 60); // launch 10 + take-update's tap 50, once
  assert.equal(a.resets, 20);
  assert.equal(a.steps, 135);
  assert.equal(a.overhead, 300 - 60 - 20 - 135);
  assert.equal(a.passed, true);
  const b = r.flows.find((f) => f.name === 'Flow B');
  assert.equal(b.setup, 30);
  assert.equal(b.steps, 10);
  assert.equal(b.passed, false);
});

test('totals and medians, and a step over 120 s is flagged', () => {
  const { run, out } = fixture();
  const r = timeRun(run, out);
  assert.equal(r.total.wall, 370);
  assert.equal(r.median.wall, 185);
  assert.deepEqual(r.slow, [{ flow: 'Flow A', command: 'assertConditionCommand', seconds: 130 }]);
});
