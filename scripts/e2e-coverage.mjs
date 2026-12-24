#!/usr/bin/env node
// Lists the checks in old Maestro flows that a merged flow no longer has, so merging never drops one silently.
//   node scripts/e2e-coverage.mjs --base 21f0cd7f --old 04,11,43 --new .maestro/flows/m02-quick-plot.yaml --allow .maestro/coverage-allow.txt
//   node scripts/e2e-coverage.mjs --old-files a.yaml,b.yaml --new merged.yaml
// A check is an assertVisible / assertNotVisible / extendedWaitUntil / assertTrue, or an api.js runScript whose ACTION
// starts with "expect", anywhere in the flow (inside runFlow commands, repeat and retry too; not in subflow files).
// Timeouts and optional don't count; a check made N times in the old flows must be made N times in the new ones. Old flows come from git at --base (map/.maestro/flows/NN-*.yaml). --allow lists
// checks dropped on purpose, one per line as printed, then "# reason". Exit 1 when one is missing and not allowed.
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { basename } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
let YAML;
try {
  YAML = require('yaml');
} catch {
  console.error("e2e-coverage needs the 'yaml' package (it comes with Metro). Add it: npm i -D yaml");
  process.exit(2);
}

const ASSERTS = new Set(['assertVisible', 'assertNotVisible']);
const NESTED = new Set(['runFlow', 'repeat', 'retry']);

const tidy = (v) => (typeof v === 'string' ? v.replace(/\s+/g, ' ').trim() : v);

/** A selector as a sorted map: a bare string is its text. */
function selector(v) {
  const map = typeof v === 'object' && v !== null ? v : { text: v };
  const out = {};
  for (const k of Object.keys(map).sort()) if (k !== 'optional') out[k] = typeof map[k] === 'object' ? selector(map[k]) : tidy(String(map[k]));
  return out;
}

function walk(commands, out) {
  for (const item of commands ?? []) {
    if (typeof item !== 'object' || item === null) continue;
    for (const [name, v] of Object.entries(item)) {
      if (ASSERTS.has(name)) out.push(JSON.stringify([name, selector(v)]));
      else if (name === 'extendedWaitUntil') {
        for (const kind of ['visible', 'notVisible']) if (v?.[kind] !== undefined) out.push(JSON.stringify([`extendedWaitUntil.${kind}`, selector(v[kind])]));
      } else if (name === 'assertTrue') out.push(JSON.stringify([name, tidy(String(typeof v === 'object' ? v.condition : v))]));
      else if (name === 'runScript' && typeof v === 'object' && String(v.file ?? '').endsWith('api.js')) {
        const env = v.env ?? {};
        if (String(env.ACTION ?? '').startsWith('expect')) {
          const rest = {};
          for (const k of Object.keys(env).sort()) if (k !== 'AS') rest[k] = tidy(String(env[k]));
          out.push(JSON.stringify(['api', rest]));
        }
      } else if (NESTED.has(name) && typeof v === 'object' && v !== null) walk(v.commands, out);
    }
  }
}

/** Every check in a flow file's text, normalized (see the header). */
export function checksOf(yamlText) {
  const docs = YAML.parseAllDocuments(yamlText).map((d) => d.toJS());
  const commands = docs.length > 1 ? docs[docs.length - 1] : Array.isArray(docs[0]) ? docs[0] : [];
  const out = [];
  walk(commands, out);
  return out;
}

function args(argv) {
  const o = {};
  for (let i = 0; i < argv.length; i += 2) o[argv[i].replace(/^--/, '')] = argv[i + 1];
  return o;
}

function oldFlows(o) {
  if (o['old-files']) return o['old-files'].split(',').map((p) => ({ id: basename(p).split('-')[0], text: readFileSync(p, 'utf8') }));
  const names = execFileSync('git', ['ls-tree', '--name-only', o.base, '.maestro/flows/'], { encoding: 'utf8' }).split('\n').filter(Boolean);
  return o.old.split(',').map((id) => {
    const path = names.find((n) => basename(n).startsWith(`${id}-`));
    if (!path) throw new Error(`No flow ${id} at ${o.base}`);
    return { id, text: execFileSync('git', ['show', `${o.base}:./${path}`], { encoding: 'utf8' }) };
  });
}

function main() {
  const o = args(process.argv.slice(2));
  if (!o.new || (!o.old && !o['old-files']) || (o.old && !o.base)) {
    console.error('Usage: e2e-coverage.mjs --base REV --old 04,11 --new a.yaml[,b.yaml] [--allow FILE]');
    process.exit(2);
  }
  const have = new Map();
  for (const c of o.new.split(',').flatMap((p) => checksOf(readFileSync(p, 'utf8')))) have.set(c, (have.get(c) ?? 0) + 1);
  const allowed = new Set(
    o.allow ? readFileSync(o.allow, 'utf8').split('\n').map((l) => l.replace(/\s+#.*$/, '').trim()).filter(Boolean) : [],
  );
  // Counted, not just present: a check two old flows each make must be made twice in the merged flow.
  const want = new Map(); // check → the old flows' ids, once per copy
  for (const { id, text } of oldFlows(o)) for (const c of checksOf(text)) want.set(c, [...(want.get(c) ?? []), id]);
  let missing = 0;
  let total = 0;
  for (const [check, ids] of want) {
    total += ids.length;
    const kept = have.get(check) ?? 0;
    if (kept >= ids.length || allowed.has(check)) continue;
    missing += ids.length - kept;
    const from = [...new Set(ids)].join(',');
    console.log(kept ? `${from}: ${check} (${kept} of ${ids.length})` : `${from}: ${check}`);
  }
  console.log(missing ? `${missing} of ${total} old checks missing.` : `All ${total} old checks are in the new flows.`);
  process.exit(missing ? 1 : 0);
}

if (process.argv[1] === fileURLToPath(import.meta.url)) main();
