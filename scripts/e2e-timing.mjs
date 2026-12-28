#!/usr/bin/env node
// Splits a Maestro run's time per flow into setup, section resets, the flow's own steps, and Maestro's overhead.
//   node scripts/e2e-timing.mjs build/maestro/<run>/<timestamp> <runner output .txt>
// Wall time comes from the runner's "[Passed] Name (5m 3s)" lines. Each top-level step in <flow>/commands.json counts toward
// what it is: setup (fresh-signed-out, sign-in-user*, reset-*, take-update), resets (section-reset*),
// or the flow's steps; each top-level command counts in full. Conditions is the part of steps spent checking when:/while:
// (a container's time beyond its commands'). Overhead is wall time minus setup, resets and steps. Steps over 120 s are
// flagged: a stall (the Mac asleep) would skew the totals.
import { readdirSync, readFileSync, existsSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

const CONTAINERS = new Set(['runFlowCommand', 'repeatCommand', 'retryCommand']);
const SLOW_MS = 120_000;

function kindOf(source) {
  const s = String(source ?? '');
  if (/section-reset/.test(s)) return 'resets';
  if (/(fresh-signed-out|sign-in-user\d(-typed)?|reset-(both|user\d)|take-update)\.yaml$/.test(s)) return 'setup';
  return null;
}

function wallTimes(outText) {
  const walls = {};
  for (const line of outText.split('\n')) {
    const m = line.match(/^\[(Passed|Failed)\] (.*?) \((?:(\d+)h )?(?:(\d+)m )?(\d+)s\)/);
    if (m) walls[m[2]] = { wall: Number(m[3] ?? 0) * 3600 + Number(m[4] ?? 0) * 60 + Number(m[5]), passed: m[1] === 'Passed' };
  }
  return walls;
}

const median = (xs) => {
  const s = [...xs].sort((a, b) => a - b);
  return s.length ? (s.length % 2 ? s[(s.length - 1) / 2] : (s[s.length / 2 - 1] + s[s.length / 2]) / 2) : 0;
};

/** Per-flow times in seconds, totals, medians and slow steps for one run. */
export function timeRun(runDir, outFile) {
  const walls = wallTimes(readFileSync(outFile, 'utf8'));
  const flows = [];
  const slow = [];
  for (const name of readdirSync(runDir).sort()) {
    const file = join(runDir, name, 'commands.json');
    if (!existsSync(file) || !walls[name]) continue;
    const sums = { setup: 0, resets: 0, steps: 0, conditions: 0 };
    const cmds = JSON.parse(readFileSync(file, 'utf8'));
    let top = 'steps'; // the kind of the current top-level command
    cmds.forEach((e, i) => {
      const command = Object.keys(e.command ?? {})[0] ?? '?';
      const depth = e.metadata?.depth ?? 0;
      const ms = e.metadata?.duration ?? 0;
      const container = CONTAINERS.has(command);
      if (depth === 0) {
        top = (container && kindOf(e.command[command]?.sourceDescription)) || 'steps';
        sums[top] += ms;
      }
      if (container && top === 'steps') {
        // Its own time, beyond what its commands took: checking its when:/while: (and Maestro between them).
        let children = 0;
        for (let j = i + 1; j < cmds.length && (cmds[j].metadata?.depth ?? 0) > depth; j++) {
          if ((cmds[j].metadata?.depth ?? 0) === depth + 1) children += cmds[j].metadata?.duration ?? 0;
        }
        sums.conditions += Math.max(0, ms - children);
      }
      if (!container && ms > SLOW_MS) slow.push({ flow: name, command, seconds: Math.round(ms / 1000) });
    });
    const s = (ms) => Math.round(ms / 1000);
    const f = { name, wall: walls[name].wall, passed: walls[name].passed, setup: s(sums.setup), resets: s(sums.resets), steps: s(sums.steps), conditions: s(sums.conditions) };
    f.overhead = f.wall - f.setup - f.resets - f.steps;
    flows.push(f);
  }
  const keys = ['wall', 'setup', 'resets', 'steps', 'conditions', 'overhead'];
  const total = Object.fromEntries(keys.map((k) => [k, flows.reduce((a, f) => a + f[k], 0)]));
  const med = Object.fromEntries(keys.map((k) => [k, median(flows.map((f) => f[k]))]));
  return { flows, total, median: med, slow };
}

const mmss = (sec) => { const r = Math.round(sec); return `${Math.floor(r / 60)}m ${String(r % 60).padStart(2, '0')}s`; };

function main() {
  const [runDir, outFile] = process.argv.slice(2);
  if (!runDir || !outFile) {
    console.error('Usage: e2e-timing.mjs <run dir> <runner output .txt>');
    process.exit(2);
  }
  const r = timeRun(runDir, outFile);
  const row = (label, f) => `${label.padEnd(44)} ${mmss(f.wall).padStart(8)} ${mmss(f.setup).padStart(8)} ${mmss(f.resets).padStart(8)} ${mmss(f.steps).padStart(8)} ${mmss(f.conditions).padStart(10)} ${mmss(f.overhead).padStart(8)}`;
  console.log(`${'flow'.padEnd(44)} ${'wall'.padStart(8)} ${'setup'.padStart(8)} ${'resets'.padStart(8)} ${'steps'.padStart(8)} ${'conditions'.padStart(10)} ${'overhead'.padStart(8)}`);
  for (const f of r.flows) console.log(row(`${f.passed ? '' : '✗ '}${f.name}`, f));
  console.log(row(`TOTAL (${r.flows.length} flows)`, r.total));
  console.log(row('MEDIAN', r.median));
  for (const s of r.slow) console.log(`slow: ${s.flow}: ${s.command} took ${s.seconds} s`);
}

if (process.argv[1] === fileURLToPath(import.meta.url)) main();
