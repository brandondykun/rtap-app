import { map, type Observable } from 'rxjs';

import type { components } from '@/lib/api/schema';
import type { AppDb } from '@/lib/db/app-db';
import { Tables } from '@/lib/db/schema';

import { formatDateTime, PLAN_NAMES } from './subscription';

type OpPass = components['schemas']['OpPass'];

/** A running pass's mission when it isn't on this phone (used from another phone). */
const SOME_MISSION = 'a mission not on this device';

/**
 * One line of Account's Op Passes: the pass ("Squad Op Pass") and where it stands: not used yet (bought when), or in use
 * on its mission and when it expires.
 */
export function passText(pass: OpPass, missionName: string | null): { title: string; detail: string } {
  const title = `${PLAN_NAMES[pass.plan]} Op Pass`;
  if (pass.expires_at === null) return { title, detail: `Not used yet. Bought ${formatDateTime(Date.parse(pass.created_at))}` };
  return { title, detail: `In use on ${missionName ?? SOME_MISSION}. Expires ${formatDateTime(Date.parse(pass.expires_at))}` };
}

/**
 * The passes Account lists: the ones in use (soonest to expire first), then the ones not used yet (newest first). Used
 * up and refunded ones are left out.
 */
export function currentPasses(passes: readonly OpPass[], now: number): OpPass[] {
  const unused = passes.filter((p) => p.expires_at === null).sort((a, b) => Date.parse(b.created_at) - Date.parse(a.created_at));
  const inUse = passes
    .filter((p) => p.expires_at !== null && p.mission !== null && Date.parse(p.expires_at) > now)
    .sort((a, b) => Date.parse(a.expires_at!) - Date.parse(b.expires_at!));
  return [...inUse, ...unused];
}

/** The names of the missions passes were used on, as this phone has them. */
export function observeMissionNames(db: AppDb, ids: readonly string[]): Observable<Map<string, string>> {
  const list = [...new Set(ids)];
  return db
    .watch<{ id: string; name: string }>(`SELECT id, name FROM ${Tables.missions} WHERE id IN (${list.map(() => '?').join(', ') || 'NULL'})`, list, [Tables.missions])
    .pipe(map((rows) => new Map(rows.map((r) => [r.id, r.name]))));
}
