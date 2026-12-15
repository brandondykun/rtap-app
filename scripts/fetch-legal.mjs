// Writes src/features/terms/bundled-legal.json from a running API: node scripts/fetch-legal.mjs <apiBaseUrl>
import { writeFileSync } from 'node:fs';

const base = process.argv[2]?.replace(/\/+$/, '');
if (!base) {
  console.error('Usage: node scripts/fetch-legal.mjs <apiBaseUrl>');
  process.exit(1);
}

async function load(kind) {
  const url = `${base}/api/v1/legal/${kind}/`;
  const res = await fetch(url);
  if (!res.ok) throw new Error(`${url} answered ${res.status}; publish the ${kind} first`);
  const { version, title, body } = await res.json();
  if (!version || !title || !body) throw new Error(`${url} is missing a version, title or body`);
  return { kind, version, title, body };
}

try {
  const pair = { terms: await load('terms'), privacy: await load('privacy') };
  const out = new URL('../src/features/terms/bundled-legal.json', import.meta.url);
  writeFileSync(out, `${JSON.stringify(pair, null, 2)}\n`);
  console.log(`Wrote terms ${pair.terms.version} and privacy ${pair.privacy.version}`);
} catch (e) {
  console.error(String(e instanceof Error ? e.message : e));
  process.exit(1);
}
