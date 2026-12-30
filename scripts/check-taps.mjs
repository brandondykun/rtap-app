#!/usr/bin/env node
// Lists Maestro taps that wait for their result without going through tap-until.yaml / tap-until-gone.yaml, and
// launches that wait for the first screen without launched.yaml (a launch on the Simulator can hang on the splash).
// The iOS Simulator drops taps just after the screen changes, and Maestro doesn't retry them there; those subflows tap
// again when the result hasn't come. Run by scripts/e2e.sh before a run; exits 1 with the places to change.
//   node scripts/check-taps.mjs [files…]   (default: .maestro/flows and .maestro/subflows)
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

/** Taps (`- tapOn: "…"`, `- tapOn: {…}` or `- tapOn:` with its selector on the lines below) whose next step, comments
 * aside, is a wait for a result that isn't optional (not those marked `# no-retry: <why>` just above). */
export function bareTaps(yaml) {
  const lines = yaml.split('\n');
  const found = [];
  lines.forEach((line, i) => {
    const tap = line.match(/^(\s*)- tapOn:(?: (".*"|\{.*\}))?\s*$/);
    if (!tap) return;
    // A tap that can't be told by a plain result says why, in a comment ending just above it that starts "no-retry:".
    let c = i - 1;
    while (c >= 0 && /^\s*#/.test(lines[c]) && !/^\s*# no-retry:/.test(lines[c])) c--;
    if (c >= 0 && /^\s*# no-retry:/.test(lines[c])) return;
    const indent = tap[1];
    let j = i + 1;
    const selector = [];
    if (!tap[2]) while (j < lines.length && lines[j].startsWith(`${indent}  `)) selector.push(lines[j++].trim());
    while (j < lines.length && lines[j].startsWith(`${indent}#`)) j++;
    if (lines[j] !== `${indent}- extendedWaitUntil:`) return;
    let k = j + 1;
    let optional = false;
    while (k < lines.length && lines[k].startsWith(`${indent}  `)) {
      if (/^\s+optional: true\s*$/.test(lines[k])) optional = true;
      k++;
    }
    if (!optional) found.push({ line: i + 1, tap: tap[2] ?? selector.join(' ') });
  });
  return found;
}

/** Launches (`- launchApp`) whose next step is a wait for the first screen that isn't optional, not launched.yaml. */
export function bareLaunches(yaml) {
  const lines = yaml.split('\n');
  const found = [];
  lines.forEach((line, i) => {
    const launch = line.match(/^(\s*)- launchApp:?\s*$/);
    if (!launch) return;
    const indent = launch[1];
    let j = i + 1;
    while (j < lines.length && (lines[j].startsWith(`${indent}  `) || lines[j].startsWith(`${indent}#`))) j++;
    if (lines[j] !== `${indent}- extendedWaitUntil:`) return;
    let k = j + 1;
    let optional = false;
    while (k < lines.length && lines[k].startsWith(`${indent}  `)) {
      if (/^\s+optional: true\s*$/.test(lines[k])) optional = true;
      k++;
    }
    if (!optional) found.push({ line: i + 1 });
  });
  return found;
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const root = fileURLToPath(new URL('../.maestro/', import.meta.url));
  const files = process.argv.slice(2).length
    ? process.argv.slice(2)
    : ['flows', 'subflows'].flatMap((d) =>
        readdirSync(join(root, d))
          .filter((f) => f.endsWith('.yaml') && !['tap-until.yaml', 'tap-until-gone.yaml', 'tap-target.yaml', 'launched.yaml'].includes(f))
          .map((f) => join(root, d, f)),
      );
  const taps = files.flatMap((f) => bareTaps(readFileSync(f, 'utf8')).map((t) => `${f}:${t.line} tapOn ${t.tap}`));
  const launches = files.flatMap((f) => bareLaunches(readFileSync(f, 'utf8')).map((l) => `${f}:${l.line} launchApp`));
  if (taps.length) console.error(`Taps that wait for their result should go through tap-until.yaml or tap-until-gone.yaml:\n${taps.join('\n')}`);
  if (launches.length) console.error(`Launches that wait for the first screen should go through launched.yaml:\n${launches.join('\n')}`);
  if (taps.length || launches.length) process.exit(1);
}
