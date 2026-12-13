/**
 * Renders the self-position icons and the map label chip into assets/map/ (colors from theme
 * tokens). Run: npm run build:map-images
 */
import { Resvg } from '@resvg/resvg-js';
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

import {
  DRAFT_RING_RADIUS,
  DRAFT_RING_SIZE,
  LABEL_CHIP_SPEC,
  SELF_CONE_RADIUS,
  SELF_DISC,
  SELF_ICON_SIZE,
  TEAMMATE_ICON_SCALE,
  TEAMMATE_ICON_SIZE,
  TEAMMATE_ROLE_CONE_RADIUS,
  TEAMMATE_ROLE_CONE_SIZE,
} from '../src/features/map/images/map-image-specs';
import { mapColors } from '../src/theme/tokens';

const OUT_DIR = join(__dirname, '..', 'assets/map');
const colors = mapColors('dark');
const S = SELF_ICON_SIZE;
const C = S / 2;

// View cone: ±25° wedge pointing north from the center `c`, `r` long.
function viewCone(c: number, r: number): string {
  const dx = r * Math.sin((25 * Math.PI) / 180);
  const dy = r * Math.cos((25 * Math.PI) / 180);
  return `<path d="M${c} ${c} L${c - dx} ${c - dy} A${r} ${r} 0 0 1 ${c + dx} ${c - dy} Z" fill="${colors.self}" fill-opacity="0.35"/>`;
}
const cone = viewCone(C, SELF_CONE_RADIUS);
// White-ringed disc (ring uses the primary text color) with a dark north-pointing arrow.
const selfDisc = (c: number, scale: number) =>
  `<circle cx="${c}" cy="${c}" r="${SELF_DISC.radius * scale}" fill="${colors.self}" stroke="${colors.text}" stroke-width="${SELF_DISC.ring * scale}"/>`;
const disc = selfDisc(C, 1);
const selfArrowPath = `M${C} ${C - 8} L${C + 6} ${C + 7} L${C} ${C + 3.5} L${C - 6} ${C + 7} Z`;
const arrow = `<path d="${selfArrowPath}" fill="${colors['surface-input']}"/>`;
const dot = `<circle cx="${C}" cy="${C}" r="3" fill="${colors['surface-input']}"/>`;
// Averaged position (Average mode): the plain icon, with an orange arrow or dot laid inside its dark one, leaving a thin
// dark border so the orange stands off the blue disc. The orange arrow is the dark arrow's own shape with a dark stroke,
// clipped to that shape: half the stroke shows as an even inner border and nothing grows past the plain icon.
const averagedArrow =
  arrow +
  `<clipPath id="arrow"><path d="${selfArrowPath}"/></clipPath>` +
  `<path d="${selfArrowPath}" fill="${colors.averaged}" stroke="${colors['surface-input']}" stroke-width="1.6" stroke-linejoin="round" clip-path="url(#arrow)"/>`;
const averagedDot = dot + `<circle cx="${C}" cy="${C}" r="2.2" fill="${colors.averaged}"/>`;

const svg = (body: string) => `<svg xmlns="http://www.w3.org/2000/svg" width="${S}" height="${S}" viewBox="0 0 ${S} ${S}">${body}</svg>`;

function writeScaled(name: string, source: string) {
  for (const scale of [1, 2, 3]) {
    const png = new Resvg(source, { fitTo: { mode: 'zoom', value: scale } }).render().asPng();
    writeFileSync(join(OUT_DIR, `${name}${scale === 1 ? '' : `@${scale}x`}.png`), png);
  }
}

mkdirSync(OUT_DIR, { recursive: true });
writeScaled('self', svg(cone + disc + arrow));
writeScaled('self-no-heading', svg(disc + dot));
// Your own icon for lists (the Team menu): the disc and arrow without the map's view cone, cropped to the disc there.
writeScaled('self-arrow', svg(disc + arrow));
writeScaled('self-averaged', svg(cone + disc + averagedArrow));
writeScaled('self-averaged-no-heading', svg(disc + averagedDot));
// Position set by hand: a dashed ring around a small dot, so it never passes for a live GPS fix (and has no heading).
const manualRing = `<circle cx="${C}" cy="${C}" r="11" fill="${colors['surface-input']}" fill-opacity="0.6" stroke="${colors.self}" stroke-width="3" stroke-dasharray="5 3"/>`;
const manualDot = `<circle cx="${C}" cy="${C}" r="3" fill="${colors.self}"/>`;
writeScaled('self-manual', svg(manualRing + manualDot));

// A teammate (live locations): your own icon scaled down, without the arrow: the plain disc, and, on a canvas of the
// same size, the view cone, which the layer draws under the disc and turns to the teammate's heading.
const TS = TEAMMATE_ICON_SIZE;
const TC = TS / 2;
const mateSvg = (body: string) => `<svg xmlns="http://www.w3.org/2000/svg" width="${TS}" height="${TS}" viewBox="0 0 ${TS} ${TS}">${body}</svg>`;
writeScaled('teammate', mateSvg(selfDisc(TC, TEAMMATE_ICON_SCALE)));
// A teammate whose last position came from the background: the same disc with a dark centre dot (the approved mockup),
// the same dark as your own icon's arrow. Dot radius 5 at the full 11/9 disc size, scaled with it.
const backgroundDot = `<circle cx="${TC}" cy="${TC}" r="${5 * TEAMMATE_ICON_SCALE}" fill="${colors['surface-input']}"/>`;
writeScaled('teammate-hollow', mateSvg(selfDisc(TC, TEAMMATE_ICON_SCALE) + backgroundDot));
writeScaled('teammate-heading', mateSvg(viewCone(TC, SELF_CONE_RADIUS * TEAMMATE_ICON_SCALE)));
// A teammate drawn as their role symbol: the same cone, longer, so it shows past the symbol's frame drawn over it.
const RS = TEAMMATE_ROLE_CONE_SIZE;
writeScaled(
  'teammate-role-heading',
  `<svg xmlns="http://www.w3.org/2000/svg" width="${RS}" height="${RS}" viewBox="0 0 ${RS} ${RS}">${viewCone(RS / 2, TEAMMATE_ROLE_CONE_RADIUS)}</svg>`,
);

// Chips are drawn at 3× and saved under their @3x name (see LABEL_CHIP_SPEC for why there is no scale option).
const { sizePx, radiusPx, scale: chipScale } = LABEL_CHIP_SPEC;
const chipFile = (name: string) => join(OUT_DIR, `${name}@${chipScale}x.png`);
const chip = `<svg xmlns="http://www.w3.org/2000/svg" width="${sizePx}" height="${sizePx}" viewBox="0 0 ${sizePx} ${sizePx}"><rect width="${sizePx}" height="${sizePx}" rx="${radiusPx}" fill="${colors['map-label-bg']}"/></svg>`;
writeFileSync(chipFile('label-chip'), new Resvg(chip).render().asPng());
// Square chip for line labels: scaled as one piece (no stretch zones), so it stays whole when rotated.
const squareChip = `<svg xmlns="http://www.w3.org/2000/svg" width="${sizePx}" height="${sizePx}" viewBox="0 0 ${sizePx} ${sizePx}"><rect width="${sizePx}" height="${sizePx}" fill="${colors['map-label-bg']}"/></svg>`;
writeFileSync(chipFile('label-chip-square'), new Resvg(squareChip).render().asPng());

// Draft selection ring: dashed amber circle with four tick marks (mockup "HOS-4 · NEW").
const D = DRAFT_RING_SIZE;
const DC = D / 2;
const ticks = [0, 90, 180, 270]
  .map((a) => {
    const r = (a * Math.PI) / 180;
    const [sx, sy] = [Math.sin(r), -Math.cos(r)];
    const x1 = DC + sx * (DRAFT_RING_RADIUS + 3);
    const y1 = DC + sy * (DRAFT_RING_RADIUS + 3);
    const x2 = DC + sx * (DRAFT_RING_RADIUS + 11);
    const y2 = DC + sy * (DRAFT_RING_RADIUS + 11);
    return `<line x1="${x1}" y1="${y1}" x2="${x2}" y2="${y2}" stroke="${colors.accent}" stroke-width="2.5" stroke-linecap="round"/>`;
  })
  .join('');
const ring = `<svg xmlns="http://www.w3.org/2000/svg" width="${D}" height="${D}" viewBox="0 0 ${D} ${D}"><circle cx="${DC}" cy="${DC}" r="${DRAFT_RING_RADIUS}" fill="${colors.accent}" fill-opacity="0.15" stroke="${colors.accent}" stroke-width="2" stroke-dasharray="5 4"/>${ticks}</svg>`;
writeScaled('draft-ring', ring);

// Accent label chip for the draft ("HOS-4 · NEW"): same geometry as the dark chip.
const accentChip = `<svg xmlns="http://www.w3.org/2000/svg" width="${sizePx}" height="${sizePx}" viewBox="0 0 ${sizePx} ${sizePx}"><rect width="${sizePx}" height="${sizePx}" rx="${radiusPx}" fill="${colors.accent}"/></svg>`;
writeFileSync(chipFile('label-chip-accent'), new Resvg(accentChip).render().asPng());

console.log(`Wrote map images to ${OUT_DIR}`);

// Line end arrow: a filled chevron pointing up (north); the layer rotates it to the line's bearing.
const A = 24;
const arrowPath = `M${A / 2} 3 L${A - 4} ${A - 5} L${A / 2} ${A - 9} L4 ${A - 5} Z`;
const lineArrow = `<svg xmlns="http://www.w3.org/2000/svg" width="${A}" height="${A}" viewBox="0 0 ${A} ${A}"><path d="${arrowPath}" fill="${colors.friendly}" stroke="${colors['point-symbol-halo']}" stroke-width="2" stroke-linejoin="round"/></svg>`;
writeScaled('line-arrow', lineArrow);

// FLOT decoration: a small semicircle (bump) repeated along the line.
const F = 14;
const flot = `<svg xmlns="http://www.w3.org/2000/svg" width="${F}" height="${F}" viewBox="0 0 ${F} ${F}"><path d="M2 ${F / 2} A5 5 0 0 1 ${F - 2} ${F / 2}" fill="none" stroke="${colors['point-symbol-halo']}" stroke-width="4"/><path d="M2 ${F / 2} A5 5 0 0 1 ${F - 2} ${F / 2}" fill="none" stroke="${colors.friendly}" stroke-width="2"/></svg>`;
writeScaled('line-flot-arc', flot);

// Draft vertex: white disc with a dark ring; the number is drawn as text on top.
const V = 22;
const vertex = `<svg xmlns="http://www.w3.org/2000/svg" width="${V}" height="${V}" viewBox="0 0 ${V} ${V}"><circle cx="${V / 2}" cy="${V / 2}" r="${V / 2 - 1.5}" fill="${colors.text}" stroke="${colors['surface-input']}" stroke-width="2"/></svg>`;
writeScaled('line-vertex', vertex);

// Quick plot temporary point: amber reticle — translucent disc, dashed ring, four ticks, center dot.
const R = 56;
const RC = R / 2;
const tick = (x1: number, y1: number, x2: number, y2: number) =>
  `<line x1="${x1}" y1="${y1}" x2="${x2}" y2="${y2}" stroke="${colors['point-symbol-halo']}" stroke-width="5" stroke-linecap="round"/><line x1="${x1}" y1="${y1}" x2="${x2}" y2="${y2}" stroke="${colors.accent}" stroke-width="2.5" stroke-linecap="round"/>`;
const reticle = `<svg xmlns="http://www.w3.org/2000/svg" width="${R}" height="${R}" viewBox="0 0 ${R} ${R}"><circle cx="${RC}" cy="${RC}" r="${RC - 2}" fill="${colors.accent}" fill-opacity="0.15" stroke="${colors.accent}" stroke-opacity="0.5" stroke-width="1.5"/><circle cx="${RC}" cy="${RC}" r="${RC - 12}" fill="none" stroke="${colors.accent}" stroke-width="2.5" stroke-dasharray="5 4"/>${tick(RC, 4, RC, 16)}${tick(RC, R - 16, RC, R - 4)}${tick(4, RC, 16, RC)}${tick(R - 16, RC, R - 4, RC)}<circle cx="${RC}" cy="${RC}" r="4" fill="${colors.text}" stroke="${colors.accent}" stroke-width="2.5"/></svg>`;
writeScaled('temp-reticle', reticle);
