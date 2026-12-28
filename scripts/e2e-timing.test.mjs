import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';

import { timeRun } from './e2e-timing.mjs';

const step = (name, depth, duration, source, status = 'COMPLETED') => ({
  command: { [name]: source ? { sourceDescription: source } : {} },
  metadata: { depth, duration, status },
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

test('time a flow spends checking a when or while condition is its own, not Maestro overhead', () => {
  const dir = mkdtempSync(join(tmpdir(), 'timing-'));
  const cmds = [
    // Setup: 40 s in all, though its commands add up to 30 (the rest is its own conditions).
    step('runFlowCommand', 0, 40_000, '../subflows/sign-in-user1.yaml'),
    step('inputTextCommand', 1, 30_000),
    // A when: that was false, so nothing ran: 7 s of checking.
    step('runFlowCommand', 0, 7_000, '{"visible":"X"}', 'SKIPPED'),
    // A repeat whose while: checks took 3 s beyond its 10 s tap.
    step('repeatCommand', 0, 13_000),
    step('tapOnElement', 1, 10_000),
    step('runFlowCommand', 0, 20_000, '../subflows/section-reset-signed-in.yaml'),
    step('runScriptCommand', 1, 12_000),
  ];
  mkdirSync(join(dir, 'run', 'F'), { recursive: true });
  writeFileSync(join(dir, 'run', 'F', 'commands.json'), JSON.stringify(cmds));
  writeFileSync(join(dir, 'out.txt'), '[Passed] F (1m 25s)\n');
  const f = timeRun(join(dir, 'run'), join(dir, 'out.txt')).flows[0];
  assert.equal(f.setup, 40);
  assert.equal(f.resets, 20);
  assert.equal(f.steps, 20); // the skipped when: (7) and the repeat (13)
  assert.equal(f.conditions, 10); // 7 + 3, part of steps
  assert.equal(f.overhead, 85 - 40 - 20 - 20);
});

test('the typed sign-in (sign-in-user1-typed, for flows about the Sign in screen) is setup too', () => {
  const dir = mkdtempSync(join(tmpdir(), 'timing-'));
  const cmds = [step('runFlowCommand', 0, 45_000, '../subflows/sign-in-user1-typed.yaml'), step('inputTextCommand', 1, 45_000), step('tapOnElement', 0, 5_000)];
  mkdirSync(join(dir, 'run', 'F'), { recursive: true });
  writeFileSync(join(dir, 'run', 'F', 'commands.json'), JSON.stringify(cmds));
  writeFileSync(join(dir, 'out.txt'), '[Passed] F (0m 50s)\n');
  const f = timeRun(join(dir, 'run'), join(dir, 'out.txt')).flows[0];
  assert.equal(f.setup, 45);
  assert.equal(f.steps, 5);
});
