import { waitFor } from '@testing-library/react-native';
import { firstValueFrom } from 'rxjs';

import { deleteItem, placePoint, setItemHidden } from '@/features/map-items/commands';
import { createMission, deleteMission, setBaseHidden } from '@/features/missions/commands';
import { makeTestContext, queuedDeletes } from '@/lib/db/test-database';

import { addItemToOverlays, createOverlay, deleteOverlay, MAX_OVERLAY_NAME, moveItemToBase, renameOverlay, setAllOverlaysHidden, setItemInOverlay, setOverlayHidden } from './commands';
import { observeBaseHidden, observeItemOverlayIds, observeMapHiddenItemIds, observeMissionOverlays, observeOverlayHiddenItemIds } from './repository';

const at = { lat: 38.9, lon: -77 };
const HOS = 'SHGPUCI--------';

async function setup(options: { synced?: boolean } = {}) {
  const ctx = makeTestContext(options);
  const m = await createMission(ctx, { name: 'Op Iron' });
  if (!m.ok) throw new Error('setup');
  const missionId = m.value.id;
  const item = async (name: string) => {
    const r = await placePoint(ctx, { missionId, coord: at, sidc: HOS, name });
    if (!r.ok) throw new Error('setup');
    return r.value.id;
  };
  const overlay = async (name: string) => {
    const r = await createOverlay(ctx, { missionId, name });
    if (!r.ok) throw new Error('setup');
    return r.value.id;
  };
  const link = (itemId: string, overlayId: string, inOverlay = true) => setItemInOverlay(ctx, { missionId, itemId, overlayId, inOverlay });
  const overlayHidden = () => firstValueFrom(observeOverlayHiddenItemIds(ctx.db, missionId));
  return { ctx, missionId, item, overlay, link, overlayHidden };
}

describe('overlays', () => {
  it('lists the mission overlays all shown at first', async () => {
    const { ctx, missionId, overlay } = await setup();
    await overlay('Phase 1');
    await overlay('Phase 2');
    const list = await firstValueFrom(observeMissionOverlays(ctx.db, missionId));
    expect(list.map((o) => [o.name, o.sortOrder, o.hidden])).toEqual([
      ['Phase 1', 0, false],
      ['Phase 2', 1, false],
    ]);
  });

  it('allows no two overlays of one name in a mission, ignoring case, nor one named Base', async () => {
    const { ctx, missionId, overlay } = await setup();
    const p1 = await overlay('Phase 1');
    const p2 = await overlay('Phase 2');
    expect(await createOverlay(ctx, { missionId, name: ' phase 1 ' })).toMatchObject({ ok: false, error: 'name_taken' });
    expect(await createOverlay(ctx, { missionId, name: 'BASE' })).toMatchObject({ ok: false, error: 'name_taken' });
    expect(await renameOverlay(ctx, p2, 'PHASE 1')).toMatchObject({ ok: false, error: 'name_taken' });
    expect(await renameOverlay(ctx, p2, 'base')).toMatchObject({ ok: false, error: 'name_taken' });
    // Its own name in other case is fine.
    expect((await renameOverlay(ctx, p1, 'PHASE 1')).ok).toBe(true);
    // Another mission may have its own Phase 1.
    const other = await createMission(ctx, { name: 'Op Steel' });
    if (!other.ok) throw new Error('setup');
    expect((await createOverlay(ctx, { missionId: other.value.id, name: 'Phase 1' })).ok).toBe(true);
    expect((await firstValueFrom(observeMissionOverlays(ctx.db, missionId))).map((o) => o.name)).toEqual(['PHASE 1', 'Phase 2']);
  });

  it('adds only one of two overlays of one name made at once', async () => {
    const { ctx, missionId } = await setup();
    const results = await Promise.all([createOverlay(ctx, { missionId, name: 'Fires' }), createOverlay(ctx, { missionId, name: 'fires' })]);
    expect(results.filter((r) => r.ok)).toHaveLength(1);
    expect(await firstValueFrom(observeMissionOverlays(ctx.db, missionId))).toHaveLength(1);
  });

  it('lists the overlays A to Z whatever order they were made in, ignoring case, with numbers by value', async () => {
    const { ctx, missionId, overlay } = await setup();
    for (const name of ['Phase 10', 'fires', 'Phase 2', 'Enemy COA 1']) await overlay(name);
    const list = await firstValueFrom(observeMissionOverlays(ctx.db, missionId));
    expect(list.map((o) => o.name)).toEqual(['Enemy COA 1', 'fires', 'Phase 2', 'Phase 10']);
  });

  it('needs a name of 1 to 32 characters, trimmed', async () => {
    const { ctx, missionId, overlay } = await setup();
    expect((await createOverlay(ctx, { missionId, name: '   ' })).ok).toBe(false);
    expect((await createOverlay(ctx, { missionId, name: 'x'.repeat(MAX_OVERLAY_NAME + 1) })).ok).toBe(false);
    const id = await overlay('  Fires  ');
    expect((await renameOverlay(ctx, id, ' Phase 3 ')).ok).toBe(true);
    expect((await firstValueFrom(observeMissionOverlays(ctx.db, missionId)))[0].name).toBe('Phase 3');
  });

  it('shows base items (in no overlay) whatever overlays are hidden', async () => {
    const { ctx, item, overlay, overlayHidden } = await setup();
    await item('BASE');
    const p1 = await overlay('Phase 1');
    await setOverlayHidden(ctx, p1, true);
    expect(await overlayHidden()).toEqual([]);
  });

  it('hides the base (items in no overlay) while Base is hidden, leaving items in a shown overlay', async () => {
    const { ctx, missionId, item, overlay, link, overlayHidden } = await setup();
    const base = await item('BASE');
    const phase = await item('PL ONE');
    const p1 = await overlay('Phase 1');
    await link(phase, p1);
    expect(await firstValueFrom(observeBaseHidden(ctx.db, missionId))).toBe(false);
    await setBaseHidden(ctx, missionId, true);
    expect(await firstValueFrom(observeBaseHidden(ctx.db, missionId))).toBe(true);
    expect(await overlayHidden()).toEqual([base]);
    await setBaseHidden(ctx, missionId, false);
    expect(await overlayHidden()).toEqual([]);
  });

  it('hides and shows every overlay at once, Base too, whether or not each was toggled before', async () => {
    const { ctx, missionId, item, overlay, link, overlayHidden } = await setup();
    const base = await item('BASE');
    const unit = await item('HOS-1');
    const p1 = await overlay('Phase 1');
    await overlay('Phase 2');
    await link(unit, p1);
    await setOverlayHidden(ctx, p1, false);
    await setAllOverlaysHidden(ctx, missionId, true);
    expect((await firstValueFrom(observeMissionOverlays(ctx.db, missionId))).map((o) => o.hidden)).toEqual([true, true]);
    expect(await overlayHidden()).toEqual([base, unit].sort());
    await setAllOverlaysHidden(ctx, missionId, false);
    expect(await overlayHidden()).toEqual([]);
    expect(await firstValueFrom(observeBaseHidden(ctx.db, missionId))).toBe(false);
  });

  it('moves an item back to Base by taking it out of every overlay', async () => {
    const { ctx, item, overlay, link } = await setup();
    const unit = await item('HOS-1');
    await link(unit, await overlay('Phase 1'));
    await link(unit, await overlay('Phase 2'));
    await moveItemToBase(ctx, unit);
    expect(await firstValueFrom(observeItemOverlayIds(ctx.db, unit))).toEqual([]);
  });

  it('hides an item once every overlay it is in is hidden, and shows it while any is shown', async () => {
    const { ctx, item, overlay, link, overlayHidden } = await setup();
    const line = await item('PL ONE');
    const p1 = await overlay('Phase 1');
    const p2 = await overlay('Phase 2');
    await link(line, p1);
    await link(line, p2);
    await setOverlayHidden(ctx, p1, true);
    expect(await overlayHidden()).toEqual([]);
    await setOverlayHidden(ctx, p2, true);
    expect(await overlayHidden()).toEqual([line]);
    await setOverlayHidden(ctx, p1, false);
    expect(await overlayHidden()).toEqual([]);
  });

  it('adds and removes an item from an overlay, once each way', async () => {
    const { ctx, item, overlay, link } = await setup();
    const unit = await item('HOS-1');
    const p1 = await overlay('Phase 1');
    await link(unit, p1);
    await link(unit, p1);
    expect(await firstValueFrom(observeItemOverlayIds(ctx.db, unit))).toEqual([p1]);
    await link(unit, p1, false);
    expect(await firstValueFrom(observeItemOverlayIds(ctx.db, unit))).toEqual([]);
  });

  it('leaves out of the map both items hidden one by one and items the overlays hide', async () => {
    const { ctx, missionId, item, overlay, link } = await setup();
    const a = await item('A');
    const b = await item('B');
    await item('C');
    const p1 = await overlay('Phase 1');
    await link(b, p1);
    await setOverlayHidden(ctx, p1, true);
    await setItemHidden(ctx, a, true);
    expect([...(await firstValueFrom(observeMapHiddenItemIds(ctx.db, missionId)))].sort()).toEqual([a, b].sort());
  });

  it('deleting an overlay keeps its items, back in the base unless in another', async () => {
    const { ctx, missionId, item, overlay, link, overlayHidden } = await setup();
    const unit = await item('HOS-1');
    const p1 = await overlay('Phase 1');
    await link(unit, p1);
    await setOverlayHidden(ctx, p1, true);
    expect(await overlayHidden()).toEqual([unit]);
    await deleteOverlay(ctx, p1);
    expect(await overlayHidden()).toEqual([]);
    expect(await firstValueFrom(observeItemOverlayIds(ctx.db, unit))).toEqual([]);
    expect(await firstValueFrom(observeMissionOverlays(ctx.db, missionId))).toEqual([]);
  });

  it('forgets an item\'s overlays when it is deleted, and a mission\'s overlays with the mission', async () => {
    const { ctx, missionId, item, overlay, link } = await setup();
    const unit = await item('HOS-1');
    const p1 = await overlay('Phase 1');
    await link(unit, p1);
    await deleteItem(ctx, unit);
    expect(await ctx.db.getAll('SELECT id FROM map_item_overlays')).toEqual([]);
    await deleteMission(ctx, missionId);
    expect(await ctx.db.getAll('SELECT id FROM overlays')).toEqual([]);
  });
});

describe('device log', () => {
  const entries = (ctx: ReturnType<typeof makeTestContext>) =>
    ctx.db.getAll<Record<string, unknown>>("SELECT * FROM activity_log WHERE subject IN ('overlay', 'map_item_overlay') ORDER BY occurred_at, id");

  it('creating and renaming an overlay record name and sort order', async () => {
    const { ctx, overlay } = await setup();
    const id = await overlay('Fires');
    await renameOverlay(ctx, id, 'Fires 2');
    const row = await ctx.db.getOptional<{ created_at: number; updated_at: number }>('SELECT created_at, updated_at FROM overlays WHERE id = ?', [id]);
    const rows = await entries(ctx);
    expect(rows.map((e) => [e.subject, e.subject_id, e.action, e.changed_fields, e.new_values, e.subject_name])).toEqual([
      ['overlay', id, 'created', '["name","sort_order"]', '{"name":"Fires","sort_order":0}', 'Fires'],
      ['overlay', id, 'updated', '["name"]', '{"name":"Fires 2"}', 'Fires'], // the name before the rename
    ]);
    expect(rows[1].occurred_at).toBe(row?.updated_at);
    expect(rows[0].occurred_at).toBeLessThan(rows[1].occurred_at as number);
  });

  it('renaming an overlay to its own name writes nothing and logs no rename; a change of case is a rename', async () => {
    const { ctx, overlay } = await setup();
    const id = await overlay('Fires');
    const before = await ctx.db.getOptional<{ updated_at: number }>('SELECT updated_at FROM overlays WHERE id = ?', [id]);
    expect((await renameOverlay(ctx, id, ' Fires ')).ok).toBe(true);
    expect(await ctx.db.getOptional('SELECT updated_at FROM overlays WHERE id = ?', [id])).toEqual(before);
    expect((await entries(ctx)).map((e) => e.action)).toEqual(['created']);
    expect((await renameOverlay(ctx, id, 'FIRES')).ok).toBe(true);
    expect((await entries(ctx)).map((e) => [e.action, e.subject_name])).toEqual([
      ['created', 'Fires'],
      ['updated', 'Fires'],
    ]);
  });

  it('adding an item to overlays records a link created named "Alpha → Fires"', async () => {
    const { ctx, item, overlay, link, missionId } = await setup();
    const a = await item('Alpha');
    const fires = await overlay('Fires');
    await link(a, fires);
    await link(a, fires);
    const [, e] = await entries(ctx);
    const row = await ctx.db.getOptional<{ id: string; created_at: number }>('SELECT id, created_at FROM map_item_overlays');
    expect(e).toMatchObject({ mission_id: missionId, subject: 'map_item_overlay', subject_id: row?.id, action: 'created', subject_name: 'Alpha → Fires', item_kind: 'point', sidc: HOS, changed_fields: '["map_item_id","overlay_id"]', occurred_at: row?.created_at });
    expect(JSON.parse(e.new_values as string)).toEqual({ map_item_id: a, overlay_id: fires });
    expect(await entries(ctx)).toHaveLength(2);
  });

  it('addItemToOverlays records one link per overlay; leaving, moving to base and deleting an overlay record removals', async () => {
    const { ctx, item, overlay, link, missionId } = await setup();
    const a = await item('Alpha');
    const f = await overlay('Fires');
    const g = await overlay('Recon');
    await addItemToOverlays(ctx, { missionId, itemId: a, overlayIds: [f, g] });
    await link(a, f, false);
    await moveItemToBase(ctx, a);
    await link(a, f);
    await deleteOverlay(ctx, f);
    // Entries of one command share an instant, so their order within it is not fixed: compare each command's as a set.
    const rows = (await entries(ctx)).filter((e) => e.subject === 'map_item_overlay' || e.action === 'deleted');
    const byTime = new Map<unknown, string[]>();
    for (const e of rows) byTime.set(e.occurred_at, [...(byTime.get(e.occurred_at) ?? []), `${e.subject} ${e.action} ${e.subject_name}`].sort());
    expect([...byTime.values()]).toEqual([
      ['map_item_overlay created Alpha → Fires', 'map_item_overlay created Alpha → Recon'],
      ['map_item_overlay deleted Alpha → Fires'],
      ['map_item_overlay deleted Alpha → Recon'],
      ['map_item_overlay created Alpha → Fires'],
      ['map_item_overlay deleted Alpha → Fires', 'overlay deleted Fires'],
    ]);
  });

  it('view-state commands and a synced context record nothing', async () => {
    const { ctx, overlay, missionId } = await setup();
    const o = await overlay('Fires');
    const before = (await entries(ctx)).length;
    await setOverlayHidden(ctx, o, true);
    await setAllOverlaysHidden(ctx, missionId, true);
    expect(await entries(ctx)).toHaveLength(before);

    const synced = makeTestContext({ synced: true });
    const m = await createMission(synced, { name: 'X' });
    if (!m.ok) throw new Error('setup');
    const s = await createOverlay(synced, { missionId: m.value.id, name: 'Fires' });
    if (!s.ok) throw new Error('setup');
    await renameOverlay(synced, s.value.id, 'F2');
    await deleteOverlay(synced, s.value.id);
    expect(await entries(synced)).toEqual([]);
  });
});

describe('deleting on a synced file', () => {
  const DELETED_AT = 1_700_000_500_000;
  const metadata = JSON.stringify({ updated_at: DELETED_AT });
  const linkIds = (s: Awaited<ReturnType<typeof setup>>) => s.ctx.db.getAll<{ id: string }>('SELECT id FROM map_item_overlays ORDER BY id');

  it('deleting an overlay queues it and its links as DELETEs carrying the delete time, and its observers see it go', async () => {
    const s = await setup({ synced: true });
    const a = await s.item('A');
    const fires = await s.overlay('Fires');
    await s.link(a, fires);
    const [link] = await linkIds(s);
    const seen: string[][] = [];
    const sub = observeMissionOverlays(s.ctx.db, s.missionId).subscribe((list) => seen.push(list.map((o) => o.name)));
    await waitFor(() => expect(seen.at(-1)).toEqual(['Fires']));

    await deleteOverlay({ ...s.ctx, now: () => DELETED_AT }, fires);

    await waitFor(() => expect(seen.at(-1)).toEqual([]));
    sub.unsubscribe();
    expect(await queuedDeletes(s.ctx.db)).toEqual([
      { type: 'synced_map_item_overlays', id: link.id, metadata },
      { type: 'synced_overlays', id: fires, metadata },
    ]);
  });

  it('taking an item out of an overlay, or out of every one, queues each link as a DELETE carrying the delete time', async () => {
    const s = await setup({ synced: true });
    const a = await s.item('A');
    const fires = await s.overlay('Fires');
    const recon = await s.overlay('Recon');
    await s.link(a, fires);
    const [first] = await linkIds(s);
    const seen: string[][] = [];
    const sub = observeItemOverlayIds(s.ctx.db, a).subscribe((ids) => seen.push(ids));
    await waitFor(() => expect(seen.at(-1)).toEqual([fires]));

    await setItemInOverlay({ ...s.ctx, now: () => DELETED_AT }, { missionId: s.missionId, itemId: a, overlayId: fires, inOverlay: false });
    await waitFor(() => expect(seen.at(-1)).toEqual([]));
    await s.link(a, recon);
    const [second] = await linkIds(s);
    await waitFor(() => expect(seen.at(-1)).toEqual([recon]));
    await moveItemToBase({ ...s.ctx, now: () => DELETED_AT + 1000 }, a);
    await waitFor(() => expect(seen.at(-1)).toEqual([]));
    sub.unsubscribe();

    expect(await queuedDeletes(s.ctx.db)).toEqual([
      { type: 'synced_map_item_overlays', id: first.id, metadata },
      { type: 'synced_map_item_overlays', id: second.id, metadata: JSON.stringify({ updated_at: DELETED_AT + 1000 }) },
    ]);
  });

  it('a file that does not sync queues nothing', async () => {
    const s = await setup();
    const a = await s.item('A');
    const fires = await s.overlay('Fires');
    await s.link(a, fires);
    await s.link(a, fires, false);
    await s.link(a, fires);
    await moveItemToBase(s.ctx, a);
    await deleteOverlay(s.ctx, fires);
    expect(await linkIds(s)).toEqual([]);
    expect(await firstValueFrom(observeMissionOverlays(s.ctx.db, s.missionId))).toEqual([]);
    expect(await s.ctx.db.getAll('SELECT id FROM ps_crud')).toEqual([]);
  });
});
