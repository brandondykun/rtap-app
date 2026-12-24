#!/usr/bin/env node
// Splits a Maestro run's time per flow into setup, section resets, the flow's own steps, and Maestro's overhead.
//   node scripts/e2e-timing.mjs build/maestro/<run>/<timestamp> <runner output .txt>
// Wall time comes from the runner's "[Passed] Name (5m 3s)" lines. Each step in <flow>/commands.json counts toward the
// outermost subflow around it: setup (fresh-signed-out, sign-in-user*, reset-*, take-update), resets (section-reset*),
// or the flow's steps. Overhead is wall time minus all three (Maestro's logs, screenshots, driver). Steps over 120 s are
// flagged: a stall (the Mac asleep) would skew the totals.
import { readdirSync, readFileSync, existsSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

const CONTAINERS = new Set(['runFlowCommand', 'repeatCommand', 'retryCommand']);
const SLOW_MS = 120_000;

function kindOf(source) {
  const s = String(source ?? '');
  if (/section-reset/.test(s)) return 'resets';
  if (/(fresh-signed-out|sign-in-user\d|reset-(both|user\d)|take-update)\.yaml$/.test(s)) return 'setup';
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
    const sums = { setup: 0, resets: 0, steps: 0 };
    const stack = []; // the kind of the outermost named subflow at each depth
    for (const e of JSON.parse(readFileSync(file, 'utf8'))) {
      const command = Object.keys(e.command ?? {})[0] ?? '?';
      const depth = e.metadata?.depth ?? 0;
      const ms = e.metadata?.duration ?? 0;
      stack.length = depth;
      const outer = stack.find(Boolean) ?? null;
      if (CONTAINERS.has(command)) {
        stack[depth] = outer ?? kindOf(e.command[command]?.sourceDescription);
        continue;
      }
      sums[outer ?? 'steps'] += ms;
      if (ms > SLOW_MS) slow.push({ flow: name, command, seconds: Math.round(ms / 1000) });
    }
    const s = (ms) => Math.round(ms / 1000);
    const f = { name, wall: walls[name].wall, passed: walls[name].passed, setup: s(sums.setup), resets: s(sums.resets), steps: s(sums.steps) };
    f.overhead = f.wall - f.setup - f.resets - f.steps;
    flows.push(f);
  }
  const keys = ['wall', 'setup', 'resets', 'steps', 'overhead'];
  const total = Object.fromEntries(keys.map((k) => [k, flows.reduce((a, f) => a + f[k], 0)]));
  const med = Object.fromEntries(keys.map((k) => [k, median(flows.map((f) => f[k]))]));
  return { flows, total, median: med, slow };
}

const mmss = (sec) => `${Math.floor(sec / 60)}m ${String(sec % 60).padStart(2, '0')}s`;

function main() {
  const [runDir, outFile] = process.argv.slice(2);
  if (!runDir || !outFile) {
    console.error('Usage: e2e-timing.mjs <run dir> <runner output .txt>');
    process.exit(2);
  }
  const r = timeRun(runDir, outFile);
  const row = (label, f) => `${label.padEnd(44)} ${mmss(f.wall).padStart(8)} ${mmss(f.setup).padStart(8)} ${mmss(f.resets).padStart(8)} ${mmss(f.steps).padStart(8)} ${mmss(f.overhead).padStart(8)}`;
  console.log(`${'flow'.padEnd(44)} ${'wall'.padStart(8)} ${'setup'.padStart(8)} ${'resets'.padStart(8)} ${'steps'.padStart(8)} ${'overhead'.padStart(8)}`);
  for (const f of r.flows) console.log(row(`${f.passed ? '' : '✗ '}${f.name}`, f));
  console.log(row(`TOTAL (${r.flows.length} flows)`, r.total));
  console.log(row('MEDIAN', r.median));
  for (const s of r.slow) console.log(`slow: ${s.flow}: ${s.command} took ${s.seconds} s`);
}

if (process.argv[1] === fileURLToPath(import.meta.url)) main();
