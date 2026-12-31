#!/usr/bin/env node
// Lists Maestro taps that wait for their result without going through tap-until.yaml / tap-until-gone.yaml, taps
// that wait for the text just typed (the form still shows it), and launches that wait for the first screen without
// launched.yaml (a launch on the Simulator can hang on the splash).
// The iOS Simulator drops taps just after the screen changes, and Maestro doesn't retry them there; those subflows tap
// again when the result hasn't come. Run by scripts/e2e.sh before a run; exits 1 with the places to change.
//   node scripts/check-taps.mjs [files…]   (default: .maestro/flows and .maestro/subflows)
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

/** Taps (`- tapOn: "…"`, `- tapOn: {…}` or `- tapOn:` with its selector on the lines below) whose next step, comments
 * aside, is a wait for a result that isn't optional, or a tap through tap-until / tap-until-gone (on what this tap
 * opened); not those marked `# no-retry: <why>` just above. */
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
    // Tapping what this tap opens: if this tap was dropped, that tap fails ("Element not found").
    const tapsNext = (l) => l !== undefined && /tap-until(-gone)?\.yaml/.test(l);
    // (`- runFlow: {file: …}` on one line, or `- runFlow:` with `file: …` on the next.)
    const run = lines[j] === `${indent}- runFlow:` ? lines[j + 1] : lines[j]?.startsWith(`${indent}- runFlow: `) ? lines[j] : undefined;
    if (tapsNext(run)) {
      found.push({ line: i + 1, tap: tap[2] ?? selector.join(' ') });
      return;
    }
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

/** Taps through tap-until that wait for (EXPECT matching) text typed earlier in the file. While the form is open it
 * still shows that text, so the wait passes whether the tap landed or not: wait for the form to go (tap-until-gone)
 * instead. Taps inside a form don't close it, and which tap does can't be told from here, so a wait on typed text
 * after the form went says so in a comment ending just above it that starts "typed-ok:". */
export function expectsTyped(yaml) {
  const found = [];
  const typed = [];
  // `${NAME}` stands for itself on both sides, so it can sit inside a regex.
  const literal = (s) => s.replace(/\$\{(\w+)\}/g, 'VAR_$1');
  const lines = yaml.split('\n');
  lines.forEach((line, i) => {
    const text = line.match(/^\s*(?:- inputText|TEXT): "(.*)"\s*$/);
    if (text) {
      typed.push(literal(text[1]));
      return;
    }
    const until = line.match(/tap-until\.yaml, env: \{.*\bEXPECT: "((?:[^"\\]|\\.)*)"/);
    if (until) {
      let rx;
      try {
        rx = new RegExp(`^(?:${literal(until[1]).replace(/\\\\/g, '\\')})$`);
      } catch {
        rx = null;
      }
      let c = i - 1;
      while (c >= 0 && /^\s*#/.test(lines[c]) && !/^\s*# typed-ok:/.test(lines[c])) c--;
      const ok = c >= 0 && /^\s*# typed-ok:/.test(lines[c]);
      if (rx && !ok && typed.some((t) => rx.test(t))) found.push({ line: i + 1, expect: until[1] });
    }
  });
  return found;
}

/** Taps through tap-until on TEAM, LAYERS or Activity that wait for something other than the panel opening. These
 * buttons toggle their panel, and what the panel lists can come from the server seconds later: tap-until would then
 * tap again and close the panel it opened. So the tap waits for the panel (EXPECT_ID "menu-panel-header"), and the
 * flow waits for the rows on its own after it. */
export function panelTaps(yaml) {
  const found = [];
  yaml.split('\n').forEach((line, i) => {
    const until = line.match(/tap-until\.yaml, env: \{TAP: "(TEAM|LAYERS|Activity\.\*)"([^}]*)\}/);
    if (until && !/^, EXPECT_ID: "menu-panel-header"(,|$)/.test(until[2])) found.push({ line: i + 1, tap: until[1] });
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
  const typed = files.flatMap((f) => expectsTyped(readFileSync(f, 'utf8')).map((t) => `${f}:${t.line} EXPECT "${t.expect}"`));
  if (typed.length) console.error(`Taps that wait for the text just typed (the form still shows it) should wait for the form to go:\n${typed.join('\n')}`);
  const panels = files.flatMap((f) => panelTaps(readFileSync(f, 'utf8')).map((t) => `${f}:${t.line} TAP "${t.tap}"`));
  if (panels.length) console.error(`TEAM, LAYERS and Activity taps should wait for the panel (EXPECT_ID: "menu-panel-header"), then for its rows:\n${panels.join('\n')}`);
  if (taps.length || launches.length || typed.length || panels.length) process.exit(1);
}
