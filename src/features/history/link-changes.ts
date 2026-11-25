import type { AppDbTx } from '@/lib/db/app-db';
import type { CommandContext } from '@/lib/db/command-context';

import { recordChange } from './device-log';

/** An item-in-overlay link with the names its history entry shows. */
export type LinkRow = {
  id: string;
  mission_id: string;
  map_item_id: string;
  overlay_id: string;
  item_name: string | null;
  item_kind: string | null;
  sidc: string | null;
  overlay_name: string | null;
};

/** The links matching `where` (a condition on `l`), oldest first, with their item's and overlay's names. */
export function selectLinks(tx: AppDbTx, where: string, params: (string | number)[]): Promise<LinkRow[]> {
  return tx.getAll<LinkRow>(
    `SELECT l.id, l.mission_id, l.map_item_id, l.overlay_id, i.name AS item_name, i.kind AS item_kind, i.sidc AS sidc, o.name AS overlay_name
     FROM map_item_overlays l
     LEFT JOIN map_items i ON i.id = l.map_item_id
     LEFT JOIN overlays o ON o.id = l.overlay_id
     WHERE ${where}
     ORDER BY l.created_at, l.id`,
    params,
  );
}

/** Logs a link made or removed, named "<item> → <overlay>" as the server names it. */
export function recordLink(tx: AppDbTx, ctx: CommandContext, link: LinkRow, action: 'created' | 'deleted', at: number): Promise<void> {
  const created = action === 'created';
  return recordChange(tx, ctx, {
    missionId: link.mission_id,
    subject: 'map_item_overlay',
    subjectId: link.id,
    action,
    fields: created ? ['map_item_id', 'overlay_id'] : [],
    values: created ? { map_item_id: link.map_item_id, overlay_id: link.overlay_id } : {},
    subjectName: `${link.item_name ?? ''} → ${link.overlay_name ?? ''}`,
    itemKind: link.item_kind,
    sidc: link.sidc,
    at,
  });
}
